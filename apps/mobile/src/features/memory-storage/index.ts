import type { MemoryCard, MemoryConflict, MemoryMutation } from "@cave/contracts/v2";
import { randomUUID } from "expo-crypto";
import { sendPage, type MemoryConnection } from "./http";
import { acceptPull, acknowledge, applyLocal } from "./mutations";
import type { MemoryPersistence } from "./persistence";

export type { MemoryPersistence, RuntimeMemoryPersistence } from "./persistence";
export { InMemoryMemoryPersistence, SqlMemoryPersistence } from "./persistence";

export type MemoryStoreOptions = MemoryConnection & {
  accountId: string;
  persistence: MemoryPersistence;
  createRequestId?: () => string;
  now?: () => number;
};
type SyncResult = { conflicts: MemoryConflict[] };
export interface MemoryStore {
  list(): Promise<MemoryCard[]>;
  listConflicts(): Promise<{ local: MemoryCard; current: MemoryCard }[]>;
  discardConflict(id: string, currentVersion: number): Promise<void>;
  /** Only use after a successful sync, immediately before selecting references. */
  listForAI(): Promise<MemoryCard[]>;
  /** Commits locally. Call sync after writing and on reconnect to drain the durable queue. */
  mutate(mutation: MemoryMutation): Promise<MemoryCard | null>;
  sync(): Promise<SyncResult>;
  subscribe(listener: () => void): () => void;
  /** Permanently close this handle on logout, account switch or unmount. */
  invalidate(): void;
}

export function createMemoryStore(options: MemoryStoreOptions): MemoryStore {
  const { accountId, persistence, now = Date.now, createRequestId = randomUUID, ...connection } = options;
  const lifetime = new AbortController();
  const listeners = new Set<() => void>();
  let revision = 0;
  let verifiedRevision = -1;
  let running: Promise<SyncResult> | undefined;

  function assertActive() {
    if (lifetime.signal.aborted) throw new Error("memory-invalidated");
  }
  function notify() {
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* An observer must not prevent invalidation. */ }
    }
  }
  function invalidate() {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    unsubscribe();
    notify();
    listeners.clear();
  }
  const unsubscribe = persistence.subscribe(accountId, event => {
    revision++;
    if (event === "clear") invalidate();
    else notify();
  });

  async function list(forAI: boolean) {
    assertActive();
    const beforeRead = revision;
    const state = await persistence.read(accountId);
    assertActive();
    if (forAI && (verifiedRevision !== revision || beforeRead !== revision)) return [];
    const blocked = new Set([...state.pending, ...state.unresolved].map(item => item.id));
    return state.cards
      .filter(card => card.ownerAccountId === accountId && (!forAI || (card.aiEnabled && !blocked.has(card.id))))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id));
  }

  async function synchronize(): Promise<SyncResult> {
    verifiedRevision = -1;
    const conflicts: MemoryConflict[] = [];
    const visited = new Set<string>();
    for (;;) {
      assertActive();
      const { cursor, sent, requestId } = await persistence.transact(accountId, state => {
        assertActive();
        const sent = state.pending[0];
        const id = sent?.id ?? null;
        let receipt = state.retry.find(item => item.id === id);
        if (!receipt) {
          receipt = { id, requestId: createRequestId() };
          state.retry.push(receipt);
        }
        return { cursor: state.cursor, sent, requestId: receipt.requestId };
      });
      assertActive();
      const beforeToken = revision;
      const page = await sendPage(connection, accountId, {
        contractVersion: "2", requestId, cursor, mutations: sent ? [sent] : [],
      }, lifetime.signal, () => beforeToken === revision);
      assertActive();
      if (!page) continue;
      const done = await persistence.transact(accountId, state => {
        assertActive();
        // Another handle may already have advanced this cursor or replaced a
        // queued edit with a deletion. Never consume that newer operation.
        if (state.cursor !== cursor || state.pending[0]?.id !== sent?.id ||
            !state.retry.some(item => item.requestId === requestId && item.id === (sent?.id ?? null))) {
          return false;
        }
        state.retry = state.retry.filter(item => item.id !== (sent?.id ?? null));
        if (sent) {
          const conflict = acknowledge(state, sent, page);
          if (conflict) conflicts.push(conflict);
          // The push receipt is not a delta page. Only pulls advance the cursor.
          return false;
        }
        if (page.hasMore && visited.has(page.cursor)) throw new Error("memory-invalid-response");
        visited.add(page.cursor);
        acceptPull(state, page);
        return !page.hasMore;
      });
      assertActive();
      if (done) {
        verifiedRevision = revision;
        return { conflicts };
      }
    }
  }

  return {
    list: () => list(false),
    listForAI: () => list(true),
    async listConflicts() {
      assertActive();
      const { cards, unresolved } = await persistence.read(accountId);
      assertActive();
      return unresolved.flatMap(local => {
        const current = cards.find(card => card.id === local.id);
        return current ? [{ local, current }] : [];
      });
    },
    async discardConflict(id, currentVersion) {
      assertActive();
      await persistence.transact(accountId, state => {
        assertActive();
        if (!state.cards.some(card => card.id === id && card.version === currentVersion)) {
          throw new Error("memory-conflict");
        }
        state.unresolved = state.unresolved.filter(item => item.id !== id);
      });
      assertActive();
    },
    async mutate(mutation) {
      assertActive();
      const card = await persistence.transact(accountId, state => {
        assertActive();
        return applyLocal(state, accountId, mutation, now());
      });
      assertActive();
      return card;
    },
    sync() {
      running ??= synchronize().finally(() => { running = undefined; });
      return running;
    },
    subscribe(listener) {
      assertActive();
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    invalidate,
  };
}
