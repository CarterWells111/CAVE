import {
  CHAT_DAILY_LIMIT, GREETING_DAILY_LIMIT, GREETING_INTERVAL_MS, TimeZoneSchema, type ChatUsage,
} from "@cave/contracts/v2";
import { digestOpaqueToken } from "../auth/crypto";

type Kind = "chat" | "report" | "greeting";
type Outcome = "accepted" | "duplicate" | "exhausted";
type Decision = { outcome: Outcome; usage: ChatUsage };
type Grants = readonly { id: string; version: number }[];

// Every card mutation (including disabling and deleting) advances its version.
// Fence the final write itself against changes after the projection check.
function memoryFence(accountId: string, grants: Grants = []) {
  return {
    sql: grants.map(() => " AND EXISTS (SELECT 1 FROM memory_cards WHERE account_id = ? AND id = ? AND version = ?)").join(""),
    values: grants.flatMap(({ id, version }) => [accountId, id.toLowerCase(), version]),
  };
}

export type RequestLease = {
  token: string;
  grants?: Grants;
  release(): Promise<void>;
  completeFree(now: number): Promise<boolean>;
};
// Longer than the bounded model call. A lost Worker cannot lock a request forever.
const LEASE_MS = 60_000;
export interface CaveUsageStore {
  read(accountId: string, timeZone: string | undefined, now: number): Promise<ChatUsage>;
  claim(accountId: string, requestId: string, payload: unknown, now: number, grants?: Grants): Promise<RequestLease | null>;
  consume(accountId: string, timeZone: string | undefined, now: number, requestId: string, kind: Kind, lease?: RequestLease): Promise<Outcome>;
  consumeWithUsage(accountId: string, timeZone: string | undefined, now: number, requestId: string, kind: Kind, lease?: RequestLease): Promise<Decision>;
  has(accountId: string, requestId: string): Promise<boolean>;
}

type WindowRow = { time_zone: string | null; starts_at: number; paid_from: number; resets_at: number };
type UsageWindow = WindowRow & { timeZone: string; localDate: string };
type Counts = { used: number; greetings: number; last_greeting: number | null; latest: number | null; seen: number; owner: string | null };
const DAY_MS = 86_400_000;

// Find the actual change of calendar date, including DST transitions at midnight.
function calendar(timeZone: string, now: number) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  });
  const today = formatter.format(now);
  const parts = formatter.formatToParts(now);
  const localDate = ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value).join("-");
  function boundary(direction: 1 | -1) {
    let inside = now;
    let outside = now + direction * 2 * DAY_MS;
    while (Math.abs(inside - outside) > 1) {
      const middle = Math.floor((inside + outside) / 2);
      if (formatter.format(middle) === today) inside = middle;
      else outside = middle;
    }
    return direction === 1 ? outside : inside;
  }
  return { localDate, boundary };
}

export class D1CaveUsageStore implements CaveUsageStore {
  constructor(private readonly db: D1Database) {}

  private async window(accountId: string, requested: string | undefined, now: number): Promise<UsageWindow> {
    if (requested !== undefined) TimeZoneSchema.parse(requested);
    // Compare-and-swap the account's active window. A concurrent V1 call must
    // inherit the V2 zone even when both clients arrive at a day boundary.
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await this.db.prepare(`SELECT time_zone, starts_at, paid_from, resets_at
        FROM cave_usage_zones WHERE account_id = ?`).bind(accountId).first<WindowRow>();
      // A second device cannot move the current reset by requesting another
      // zone. The client displays the account's actual zone from the snapshot.
      if (row && now < row.starts_at) throw new Error("usage-window-stale");
      if (row && row.resets_at > now && (row.time_zone !== null || !requested)) {
        const timeZone = row.time_zone ?? "UTC";
        return { ...row, timeZone, localDate: calendar(timeZone, now).localDate };
      }
      const zone = requested ?? row?.time_zone ?? null;
      const timeZone = zone ?? "UTC";
      const { localDate, boundary } = calendar(timeZone, now);
      const starts_at = boundary(-1);
      const resets_at = boundary(1);
      // The first explicit zone cannot clear a V1 user's outstanding UTC spend.
      const paid_from = row?.time_zone ? starts_at : Math.min(starts_at, Math.floor(now / DAY_MS) * DAY_MS);
      const result = await this.db.prepare(`INSERT INTO cave_usage_zones
        (account_id, time_zone, starts_at, paid_from, resets_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(account_id) DO UPDATE SET time_zone = excluded.time_zone,
          starts_at = excluded.starts_at, paid_from = excluded.paid_from, resets_at = excluded.resets_at
        WHERE (time_zone IS NULL AND excluded.time_zone IS NOT NULL AND starts_at <= ?)
          OR (resets_at <= ? AND time_zone IS ?)`)
        .bind(accountId, zone, starts_at, paid_from, resets_at, now, now, row?.time_zone ?? null).run();
      if (!result.success) throw new Error("usage-window-unavailable");
      if (result.meta.changes === 1) return { starts_at, paid_from, resets_at, time_zone: zone, timeZone, localDate };
    }
    throw new Error("usage-window-unavailable");
  }

  private counts(accountId: string, window: UsageWindow, digest: string | null, now: number) {
    return this.db.prepare(`SELECT
        COALESCE(SUM(CASE WHEN occurred_at >= z.paid_from THEN cost END), 0) AS used,
        COUNT(CASE WHEN cost = 0 AND occurred_at >= z.starts_at THEN 1 END) AS greetings,
        MAX(CASE WHEN cost = 0 THEN occurred_at END) AS last_greeting,
        MAX(occurred_at) AS latest, COUNT(CASE WHEN request_digest = ? THEN 1 END) AS seen,
        (SELECT lease_id FROM cave_usage_leases WHERE account_id = z.account_id
          AND request_digest = ? AND expires_at > ?) AS owner
      FROM cave_usage_zones z LEFT JOIN cave_usage_events e ON z.account_id = e.account_id
      WHERE z.account_id = ? AND z.time_zone IS ? AND z.resets_at = ?
      GROUP BY z.account_id`).bind(digest, digest, now, accountId, window.time_zone, window.resets_at);
  }

  private snapshot(window: UsageWindow, now: number, row?: Counts | null): ChatUsage {
    if (!row) throw new Error("usage-read-unavailable");
    return {
      timeZone: window.timeZone, localDate: window.localDate,
      limit: CHAT_DAILY_LIMIT, used: Math.min(row.used, CHAT_DAILY_LIMIT),
      greetingLimit: GREETING_DAILY_LIMIT, greetingsUsed: Math.min(row.greetings, GREETING_DAILY_LIMIT),
      lastGreetingAt: row.last_greeting === null ? null : new Date(row.last_greeting).toISOString(),
      resetsAt: new Date(window.resets_at).toISOString(),
      // A concurrent device may have completed while this request was queued.
      measuredAt: new Date(Math.max(now, row.latest ?? now)).toISOString(),
    };
  }

  async read(accountId: string, requested: string | undefined, now: number): Promise<ChatUsage> {
    let window = await this.window(accountId, requested, now);
    let row = await this.counts(accountId, window, null, now).first<Counts>();
    if (!row && window.time_zone === null) {
      window = await this.window(accountId, requested, now);
      row = await this.counts(accountId, window, null, now).first<Counts>();
    }
    return this.snapshot(window, now, row);
  }

  async has(accountId: string, requestId: string): Promise<boolean> {
    const row = await this.db.prepare("SELECT 1 FROM cave_usage_events WHERE account_id = ? AND request_digest = ?")
      .bind(accountId, await digestOpaqueToken(requestId.toLowerCase())).first();
    return row !== null;
  }

  async claim(accountId: string, requestId: string, payload: unknown, now: number, grants: Grants = []): Promise<RequestLease | null> {
    const key = requestId.toLowerCase();
    // Both routes pass a strict schema projection, so equivalent JSON key
    // orders produce the same fingerprint. Include the account and request ID.
    const [digest, fingerprint] = await Promise.all([
      digestOpaqueToken(key), digestOpaqueToken(JSON.stringify([accountId, key, payload])),
    ]);
    const token = crypto.randomUUID();
    const result = await this.db.prepare(`INSERT INTO cave_usage_leases
      (account_id, request_digest, payload_digest, lease_id, expires_at)
      SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (
        SELECT 1 FROM cave_usage_events WHERE account_id = ? AND request_digest = ?)
      ON CONFLICT(account_id, request_digest) DO UPDATE SET
        lease_id = excluded.lease_id, expires_at = excluded.expires_at
      WHERE payload_digest = excluded.payload_digest AND (lease_id IS NULL OR expires_at <= ?)`)
      .bind(accountId, digest, fingerprint, token, now + LEASE_MS, accountId, digest, now).run();
    if (!result.success) throw new Error("usage-claim-unavailable");
    if (!result.meta.changes) return null;
    return {
      token,
      grants,
      // A zero-cost usage event would count as a greeting. Instead seal the
      // existing lease with a non-digest marker until normal seven-day pruning.
      // claim() cannot match this marker to any payload, even after expiry.
      completeFree: async finishedAt => {
        const fence = memoryFence(accountId, grants);
        const closed = await this.db.prepare(`UPDATE cave_usage_leases SET lease_id = NULL, payload_digest = 'completed'
          WHERE account_id = ? AND request_digest = ? AND lease_id = ? AND expires_at > ?${fence.sql}`)
          .bind(accountId, digest, token, finishedAt, ...fence.values).run();
        if (!closed.success) throw new Error("usage-completion-unavailable");
        return closed.meta.changes === 1;
      },
      release: async () => {
        await this.db.prepare(`UPDATE cave_usage_leases SET lease_id = NULL
          WHERE account_id = ? AND request_digest = ? AND lease_id = ?`).bind(accountId, digest, token).run();
      },
    };
  }

  async consume(accountId: string, timeZone: string | undefined, now: number, requestId: string, kind: Kind, lease?: RequestLease): Promise<Outcome> {
    return (await this.consumeWithUsage(accountId, timeZone, now, requestId, kind, lease)).outcome;
  }

  async consumeWithUsage(accountId: string, timeZone: string | undefined, now: number, requestId: string, kind: Kind, lease?: RequestLease): Promise<Decision> {
    const digest = await digestOpaqueToken(requestId.toLowerCase());
    const window = await this.window(accountId, timeZone, now);
    const decision = await this.decide(accountId, window, now, digest, kind, lease);
    if (decision) return decision;
    // The very first V2 request may have established the zone after a V1
    // client read the legacy UTC window. Retry only a confirmed no-op.
    const current = await this.window(accountId, timeZone, now);
    const retry = await this.decide(accountId, current, now, digest, kind, lease);
    if (!retry) throw new Error("usage-window-unavailable");
    return retry;
  }

  private async decide(accountId: string, window: UsageWindow, now: number, digest: string, kind: Kind, lease?: RequestLease): Promise<Decision | null> {
    const greeting = kind === "greeting";
    // The window check, budget check and unique receipt insertion are a single
    // SQLite write statement. No decision relies on a preflight usage read.
    const allowance = greeting
      ? `(SELECT COUNT(*) FROM cave_usage_events WHERE account_id = z.account_id
           AND cost = 0 AND occurred_at >= z.starts_at) < ?
         AND NOT EXISTS (SELECT 1 FROM cave_usage_events WHERE account_id = z.account_id
           AND cost = 0 AND occurred_at > ?)`
      : `(SELECT COALESCE(SUM(cost), 0) FROM cave_usage_events WHERE account_id = z.account_id
           AND occurred_at >= z.paid_from) < ?`;
    const fence = memoryFence(accountId, lease?.grants);
    const charge = this.db.prepare(`INSERT INTO cave_usage_events (account_id, request_digest, occurred_at, cost)
      SELECT z.account_id, ?, ?, ? FROM cave_usage_zones z
      WHERE z.account_id = ? AND z.time_zone IS ? AND z.resets_at = ? AND ${allowance}
        AND (SELECT lease_id FROM cave_usage_leases WHERE account_id = z.account_id
             AND request_digest = ? AND expires_at > ?) IS ?${fence.sql}
      ON CONFLICT(account_id, request_digest) DO NOTHING`)
      .bind(digest, now, greeting ? 0 : 1, accountId, window.time_zone, window.resets_at,
        ...(greeting ? [GREETING_DAILY_LIMIT, now - GREETING_INTERVAL_MS] : [CHAT_DAILY_LIMIT]),
        digest, now, lease?.token ?? null, ...fence.values);
    // D1 rolls back the entire batch if the snapshot query fails.
    const [result, snapshot] = await this.db.batch<Counts>([charge, this.counts(accountId, window, digest, now)]);
    if (!result?.success || !snapshot?.success) throw new Error("usage-charge-unavailable");
    const row = snapshot.results[0];
    if (!row && result.meta.changes === 0 && window.time_zone === null) return null;
    return {
      // Exactly one receipt can be inserted. A driver may also count trigger cleanup.
      outcome: result.meta.changes > 0 ? "accepted"
        : row?.seen || row?.owner !== (lease?.token ?? null) ? "duplicate" : "exhausted",
      usage: this.snapshot(window, now, row),
    };
  }
}
