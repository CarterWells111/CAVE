import {
  MemoryContextSchema, MemorySyncRequestSchema, MemorySyncResponseSchema,
  type MemoryContext, type MemorySyncRequest, type MemorySyncResponse,
} from "@cave/contracts/v2";
import { z } from "zod";
import { digestLowEntropySecret } from "../auth/crypto";
import { memoryCipher, type Row } from "./cipher";
import { conflict, decide } from "./mutations";

export interface MemoryService {
  sync(accountId: string, request: MemorySyncRequest): Promise<MemorySyncResponse>;
  validateMemoryContexts(accountId: string, contexts: readonly MemoryContext[]): Promise<boolean>;
}

function placeholders(ids: string[]) {
  return ids.map(() => "?").join(",");
}

// Limit ciphertext transferred from D1, including for batches of conflicts.
// On pull, the ciphertext length safely overestimates the contract's text
// budget. An individual card is always allowed, even at its maximum size.
async function readRows(db: D1Database, account: string, cursor: number, ids: string[]) {
  const pull = ids.length === 0;
  const { results } = await db.prepare(`
    WITH candidates AS (
      SELECT account_id, id, version, sequence, length(sealed) AS size
      FROM memory_cards WHERE account_id = ? AND ${pull ? "sequence > ?" : `id IN (${placeholders(ids)})`}
      ORDER BY sequence LIMIT 101
    ), sizes AS (
      SELECT *, sum(size) OVER (ORDER BY sequence) AS total FROM candidates
    )
    SELECT s.account_id, s.id, s.version, s.sequence,
      CASE WHEN s.total <= ? OR s.total = s.size THEN m.sealed END AS sealed
    FROM sizes s JOIN memory_cards m ON m.account_id = s.account_id AND m.id = s.id
    ORDER BY s.sequence
  `).bind(account, ...(pull ? [cursor] : ids), pull ? 220_000 : 4_000_000).all<Row>();
  if (!pull && results.some(row => row.sealed === null)) throw new Error("memory-split-batch");
  const rows = results.slice(0, 100).filter(row => row.sealed !== null);
  return { rows, hasMore: rows.length < results.length };
}

// D1 executes the receipt and the card writes in one transaction. Only the
// winner of the account sequence check can write with this transaction nonce.
// MAX(sequence) cannot recede: all deletions leave a new tombstone.
function write(
  db: D1Database, owner: string, id: string, version: number, sealed: string, requestId: string, nonce: string,
) {
  return db.prepare(`
    INSERT INTO memory_cards (account_id, id, version, sequence, sealed)
    SELECT ?, ?, ?, (SELECT coalesce(max(sequence), 0) + 1 FROM memory_cards WHERE account_id = ?), ?
    WHERE EXISTS (SELECT 1 FROM memory_sync_receipts WHERE account_id = ? AND request_id = ? AND nonce = ?)
    ON CONFLICT(account_id, id) DO UPDATE SET
      version = excluded.version, sequence = excluded.sequence, sealed = excluded.sealed
    WHERE memory_cards.version = excluded.version - 1
  `).bind(owner, id, version, owner, sealed, owner, requestId, nonce);
}

// The caller supplies only the authenticated account ID. A separate
// MEMORY_ENCRYPTION_KEY_V1 is required; there is no plaintext fallback.
export function createMemoryService(db: D1Database, encryptionKeyHex: string): MemoryService {
  const cipher = memoryCipher(encryptionKeyHex);

  async function synchronize(owner: string, request: MemorySyncRequest): Promise<MemorySyncResponse> {
    const cursor = Number(request.cursor ?? 0);
    if (!Number.isSafeInteger(cursor) || cursor < 0 || String(cursor) !== (request.cursor ?? "0")) {
      throw new Error("memory-cursor-invalid");
    }
    const ids = request.mutations.map(mutation => mutation.id.toLowerCase());
    const key = request.requestId.toLowerCase();
    const digest = await digestLowEntropySecret(
      `memory-sync:v1:${encryptionKeyHex.toLowerCase()}`, JSON.stringify({ owner, request }),
    );
    for (let attempt = 0; attempt < 4; attempt++) {
      const { results: [state] } = await db.prepare(`
        SELECT c.sequence, r.digest, r.versions
        FROM (SELECT coalesce(max(sequence), 0) AS sequence FROM memory_cards WHERE account_id = ?) c
        LEFT JOIN memory_sync_receipts r ON r.account_id = ? AND r.request_id = ?
      `).bind(owner, owner, key).all<{ sequence: number; digest: string | null; versions: string | null }>();
      if (!state || (state.digest !== null && state.digest !== digest)) throw new Error("memory-request-invalid");
      const { rows, hasMore } = await readRows(db, owner, cursor, ids);
      const records = await Promise.all(rows.map(row => cipher.open(row)));
      const result: MemorySyncResponse = {
        contractVersion: "2", requestId: request.requestId, ownerAccountId: owner,
        cursor: String(cursor), hasMore: true, changes: [], conflicts: [],
      };
      const pending: D1PreparedStatement[] = [];
      const nonce = crypto.randomUUID();
      if (!ids.length) {
        result.cursor = String(rows.at(-1)?.sequence ?? cursor);
        result.hasMore = hasMore;
        result.changes = records;
      } else if (state.versions !== null) {
        // Never return historical content on replay, even after a grant
        // reversal. A newer card or tombstone supersedes the old receipt.
        const versions: number[] = JSON.parse(state.versions);
        for (const [i, id] of ids.entries()) {
          const current = records.find(row => row.id === id);
          if (!current) throw new Error("memory-receipt-invalid");
          if (versions[i] === current.version) result.changes.push(current);
          else result.conflicts.push(conflict(current));
        }
      } else {
        // Push acknowledges only its mutations. Keep the old cursor until
        // the subsequent pull to avoid skipping changes from other devices.
        for (const mutation of request.mutations) {
          const record = records.find(row => row.id === mutation.id.toLowerCase());
          const decision = decide(owner, mutation, record);
          if ("conflict" in decision) result.conflicts.push(decision.conflict);
          else if ("unchanged" in decision) result.changes.push(decision.unchanged);
          else {
            const value = decision.write;
            // Enforce the privacy change but invalidate all optimistic edits
            // and grants that depended on the obsolete base version.
            if (decision.staleRevoke) result.conflicts.push(conflict(value));
            else result.changes.push(value);
            pending.push(write(db, owner, value.id, value.version, await cipher.seal(value), key, nonce));
          }
        }
      }
      const response = MemorySyncResponseSchema.parse(result);
      if (state.digest !== null) return response;
      const versions = ids.map(id => result.changes.find(row => row.id === id)?.version ?? 0);
      const receipt = db.prepare(`
        INSERT INTO memory_sync_receipts (account_id, request_id, digest, nonce, versions)
        SELECT ?, ?, ?, ?, ?
        WHERE (SELECT coalesce(max(sequence), 0) FROM memory_cards WHERE account_id = ?) = ?
        ON CONFLICT(account_id, request_id) DO NOTHING
      `).bind(owner, key, digest, nonce, JSON.stringify(versions), owner, state.sequence);
      const [claim] = await db.batch([receipt, ...pending]);
      if (claim?.meta.changes === 1) return response;
      // Concurrent edit or repeated request: retry from the winning state.
    }
    throw new Error("memory-retry");
  }

  return {
    async sync(accountId, request) {
      try {
        return await synchronize(z.uuid().parse(accountId).toLowerCase(), MemorySyncRequestSchema.parse(request));
      } catch {
        // Never pass validation payloads, database errors or ciphertext to logs.
        throw new Error("memory-sync-failed");
      }
    },
    async validateMemoryContexts(accountId, contexts) {
      try {
        const owner = z.uuid().parse(accountId).toLowerCase();
        if (!Array.isArray(contexts) || contexts.length > 10) return false;
        if (!contexts.length) return true;
        const ids = contexts.map(context => context.id.toLowerCase());
        if (new Set(ids).size !== ids.length) return false;
        for (const context of contexts) {
          if (!MemoryContextSchema.safeParse(context).success) return false;
          const { rows } = await readRows(db, owner, 0, [context.id.toLowerCase()]);
          if (!rows[0]) return false;
          const value = await cipher.open(rows[0]);
          if (!("aiEnabled" in value) || !value.aiEnabled || context.version !== value.version
            || context.category !== value.category || context.title !== value.title || context.summary !== value.summary
            || context.people.length !== value.people.length
            || context.people.some((person: string, i: number) => person !== value.people[i])) return false;
        }
        // Re-check the complete set in one snapshot after decryption. A
        // revocation or deletion during validation changes the version.
        const { results } = await db.prepare(`
          SELECT id, version FROM memory_cards WHERE account_id = ? AND id IN (${placeholders(ids)})
        `).bind(owner, ...ids).all<Pick<Row, "id" | "version">>();
        return contexts.every(context => results.some(row =>
          row.id === context.id.toLowerCase() && row.version === context.version));
      } catch {
        return false;
      }
    },
  };
}
