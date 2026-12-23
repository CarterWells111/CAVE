import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { ChatUsageSchema } from "@cave/contracts/v2";
import { afterEach, expect, it } from "vitest";
import { D1CaveUsageStore } from "../src/services/cave-usage";
import { caveD1 } from "./cave-d1";

const databases: DatabaseSync[] = [];
afterEach(() => { for (const db of databases.splice(0)) db.close(); });
const hour = 3_600_000;
const now = Date.parse("2026-09-09T10:30:00Z");

function harness(legacy = false) {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  function migrate(file: string) {
    db.exec(readFileSync(new URL(`../migrations/${file}.sql`, import.meta.url), "utf8"));
  }
  migrate("0001_auth");
  migrate("0003_assistant_usage");
  for (const id of ["a", "b"]) db.prepare("INSERT INTO auth_accounts VALUES (?, ?, 1, '2026-09-09')").run(id, id);
  if (legacy) {
    db.prepare("INSERT INTO assistant_usage VALUES ('a', ?, 4, ?, 25)")
      .run(Date.parse("2026-09-09T09:00:00Z"), Date.parse("2026-09-09T00:00:00Z"));
  }
  migrate("0109_cave_usage");
  const binding = caveD1(db);
  return { db, first: new D1CaveUsageStore(binding), second: new D1CaveUsageStore(binding) };
}

it("serializes 51 mixed legacy/chat/report charges from two devices at 50, with no hourly cap", async () => {
  const { first, second } = harness();
  await first.read("a", "Asia/Shanghai", now);
  const results = await Promise.all(Array.from({ length: 51 }, (_, i) => i % 2
    ? first.consumeWithUsage("a", "Asia/Shanghai", now, String(i), "report")
    : second.consumeWithUsage("a", undefined, now, String(i), "chat")));
  const counts = results.filter(item => item.outcome === "accepted").map(item => item.usage.used);
  expect(counts.sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  expect(results.filter(item => item.outcome === "exhausted")).toMatchObject([{ usage: { used: 50 } }]);
  expect(await first.consume("a", "Asia/Shanghai", now, "hello", "greeting")).toBe("accepted");
  expect(await second.consume("a", undefined, now, "more", "chat")).toBe("exhausted");
  expect(ChatUsageSchema.parse(await second.read("a", undefined, now))).toMatchObject({
    timeZone: "Asia/Shanghai", used: 50, greetingsUsed: 1, resetsAt: "2026-09-09T16:00:00.000Z",
  });
  const midnight = Date.parse("2026-09-09T16:00:00Z");
  expect(await first.consume("a", "Asia/Shanghai", midnight, "more", "chat")).toBe("accepted");
  expect(await second.read("a", undefined, midnight)).toMatchObject({ used: 1, greetingsUsed: 0 });
});

it("rolls back the receipt and charge when the atomic snapshot fails", async () => {
  const { db, first } = harness();
  const binding = caveD1(db);
  const batch = binding.batch.bind(binding);
  binding.batch = statements => batch([statements[0]!, binding.prepare("SELECT * FROM missing_table").bind()]);
  const broken = new D1CaveUsageStore(binding);
  await expect(broken.consumeWithUsage("a", "UTC", now, "retry", "chat")).rejects.toThrow();
  expect(await first.has("a", "retry")).toBe(false);
  expect(await first.consumeWithUsage("a", "UTC", now, "retry", "chat")).toMatchObject({
    outcome: "accepted", usage: { used: 1 },
  });
});

it("only lets the active lease seal a free reply and removes the payload fingerprint", async () => {
  const { first, second, db } = harness();
  const stale = await first.claim("a", "free", {}, now);
  if (!stale) throw new Error("Expected lease");
  const later = now + 61_000;
  expect(await stale.completeFree(later)).toBe(false);
  const next = await second.claim("a", "free", {}, later);
  if (!next) throw new Error("Expected replacement lease");
  expect(await stale.completeFree(now)).toBe(false);
  expect(await next.completeFree(later)).toBe(true);
  expect(await first.claim("a", "free", {}, later + hour)).toBeNull();
  expect(db.prepare("SELECT payload_digest, lease_id FROM cave_usage_leases").get())
    .toMatchObject({ payload_digest: "completed", lease_id: null });
  expect(db.prepare("SELECT 1 FROM cave_usage_events").get()).toBeUndefined();
});

it("fences expired workers during both charging and release, keeping only digests for a failed attempt", async () => {
  const { db, first, second } = harness();
  const body = { question: "synthetic private question" };
  const old = await first.claim("a", "key", body, now);
  if (!old) throw new Error("Expected initial claim");
  const later = now + 60_000;
  expect(await second.claim("a", "KEY", body, later - 1)).toBeNull();
  expect(await first.consume("a", "UTC", later, "key", "chat", old)).toBe("duplicate");
  expect(await second.claim("a", "key", {}, later)).toBeNull();
  const replacement = await second.claim("a", "key", body, later);
  if (!replacement) throw new Error("Expected lease recovery");
  expect(await first.consume("a", "UTC", later, "key", "chat", old)).toBe("duplicate");
  await old.release();
  expect(await first.claim("a", "key", body, later)).toBeNull();
  expect(await second.consume("a", "UTC", later, "key", "chat", replacement)).toBe("accepted");
  expect(await first.claim("a", "key", body, later)).toBeNull();
  expect((await first.read("a", "UTC", later)).used).toBe(1);
  expect(db.prepare("SELECT * FROM cave_usage_leases").all()).toEqual([]);

  const other = await first.claim("b", "key", body, later);
  if (!other) throw new Error("Expected independent account");
  await other.release();
  const retry = db.prepare("SELECT * FROM cave_usage_leases").get();
  expect(retry).toMatchObject({ lease_id: null, request_digest: expect.stringMatching(/^[a-f0-9]{64}$/u),
    payload_digest: expect.stringMatching(/^[a-f0-9]{64}$/u) });
  expect(JSON.stringify(retry)).not.toContain(body.question);
  db.exec("DELETE FROM auth_accounts WHERE id = 'b'");
  expect(db.prepare("SELECT * FROM cave_usage_leases").all()).toEqual([]);
});

it("switches a racing legacy write to the first V2 account zone before charging", async () => {
  const { db, first } = harness();
  const binding = caveD1(db);
  const batch = binding.batch.bind(binding);
  binding.batch = async statements => {
    await first.read("a", "Asia/Shanghai", now);
    return batch(statements);
  };
  const legacy = new D1CaveUsageStore(binding);
  expect(await legacy.consumeWithUsage("a", undefined, now, "racing", "chat")).toMatchObject({
    outcome: "accepted", usage: { used: 1, timeZone: "Asia/Shanghai" },
  });
});

it("deduplicates concurrent retries by account and request across local midnight and removes records on deletion", async () => {
  const { db, first, second } = harness();
  const results = await Promise.all([
    first.consume("a", "UTC", now, "retry-key", "chat"),
    second.consume("a", "UTC", now, "RETRY-KEY", "chat"),
  ]);
  expect(results.sort()).toEqual(["accepted", "duplicate"]);
  expect(await second.has("a", "retry-key")).toBe(true);
  expect(await second.has("b", "retry-key")).toBe(false);
  expect(await first.consume("a", "UTC", now + 24 * hour, "retry-key", "report")).toBe("duplicate");
  expect(await second.read("a", "UTC", now + 24 * hour)).toMatchObject({ used: 0 });
  expect(await first.consume("b", "UTC", now, "retry-key", "chat")).toBe("accepted");
  expect(db.prepare("SELECT request_digest FROM cave_usage_events LIMIT 1").get()?.request_digest).not.toContain("retry-key");
  db.exec("DELETE FROM auth_accounts WHERE id = 'a'");
  expect(db.prepare("SELECT account_id FROM cave_usage_events").all()).toEqual([{ account_id: "b" }]);
  expect(db.prepare("SELECT account_id FROM cave_usage_zones").all()).toEqual([{ account_id: "b" }]);
  expect(await second.consume("b", "UTC", now + 8 * 24 * hour, "new", "chat")).toBe("accepted");
  expect(await first.has("b", "retry-key")).toBe(false);
});

it("enforces two greetings per day and four hours across midnight, separately from paid usage", async () => {
  const { first, second } = harness();
  const start = Date.parse("2026-09-09T23:00:00Z");
  const greet = (offset: number) => first.consume("a", "UTC", start + offset, String(offset), "greeting");
  const results = await Promise.all([greet(0), second.consume("a", "UTC", start, "parallel", "greeting")]);
  expect(results.sort()).toEqual(["accepted", "exhausted"]);
  expect(ChatUsageSchema.parse(await first.read("a", "UTC", start + hour))).toMatchObject({
    used: 0, greetingsUsed: 0, lastGreetingAt: new Date(start).toISOString(),
  });
  expect(await greet(4 * hour - 1)).toBe("exhausted");
  expect(await greet(4 * hour)).toBe("accepted");
  expect(await greet(8 * hour)).toBe("accepted");
  expect(await greet(12 * hour)).toBe("exhausted");
  expect(ChatUsageSchema.parse(await second.read("a", "UTC", start + 12 * hour))).toMatchObject({
    used: 0, greetingsUsed: 2, lastGreetingAt: new Date(start + 8 * hour).toISOString(),
  });
});

it.each([
  ["America/New_York", "2026-03-08T05:00:00Z", "2026-03-09T04:00:00Z"],
  ["America/New_York", "2026-11-01T04:00:00Z", "2026-11-02T05:00:00Z"],
  ["Asia/Kathmandu", "2026-09-09T18:15:00Z", "2026-09-10T18:15:00Z"],
  ["America/Sao_Paulo", "2018-11-03T03:00:00Z", "2018-11-04T03:00:00Z"],
])("uses the next calendar transition in %s starting %s", async (zone, start, reset) => {
  const { first } = harness();
  await first.consume("a", zone, Date.parse(start), "a", "report");
  expect(ChatUsageSchema.parse(await first.read("a", zone, Date.parse(reset) - 1))).toMatchObject({
    used: 1, resetsAt: new Date(reset).toISOString(),
  });
  expect(ChatUsageSchema.parse(await first.read("a", zone, Date.parse(reset))).used).toBe(0);
});

it("carries legacy UTC spend into the first local window and prevents resetting by switching zones", async () => {
  const { first, second } = harness(true);
  await first.consume("a", undefined, now, "legacy", "chat");
  expect(await second.read("a", undefined, now)).toMatchObject({ timeZone: "UTC", used: 26 });
  const later = Date.parse("2026-09-09T17:00:00Z");
  expect(await second.read("a", "Asia/Shanghai", later)).toMatchObject({ used: 26, localDate: "2026-09-10" });
  expect(await first.consume("a", "America/New_York", later, "switch", "report")).toBe("accepted");
  expect(await first.read("a", "America/New_York", later)).toMatchObject({ timeZone: "Asia/Shanghai", used: 27 });
  await expect(second.read("a", "Unknown/Zone", later)).rejects.toThrow();
  expect(await first.read("a", undefined, later)).toMatchObject({ timeZone: "Asia/Shanghai", used: 27 });
  const reset = Date.parse("2026-09-10T16:00:00Z");
  await first.consume("a", "Asia/Shanghai", reset - hour, "prior", "chat");
  // The new zone's day overlaps the old one. Its actual prior spend still counts.
  expect(await second.read("a", "UTC", reset)).toMatchObject({ used: 1, timeZone: "UTC" });
  await expect(first.consume("a", "Asia/Shanghai", later, "delayed", "chat")).rejects.toThrow("usage-window-stale");
  expect(await first.read("a", undefined, reset)).toMatchObject({ used: 1, timeZone: "UTC" });
});
