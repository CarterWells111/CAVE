import { z } from "zod";
import {
  MemoryCardSchema, MemoryMutationSchema, MemoryTombstoneSchema,
} from "@cave/contracts/v2";
import type { TransactionalEncryptedDatabaseManager } from "../../core/storage/database";

const StateSchema = z.strictObject({
  cards: z.array(MemoryCardSchema),
  tombstones: z.array(MemoryTombstoneSchema),
  pending: z.array(MemoryMutationSchema),
  // Local-only provenance of the latest queued edit. Older snapshots lack it.
  privateEditIds: z.array(z.uuid()).optional(),
  retry: z.array(z.strictObject({ id: z.uuid().nullable(), requestId: z.uuid() })).default([]),
  unresolved: z.array(MemoryCardSchema).default([]),
  cursor: z.string().min(1).max(512).refine(value => value.trim() === value).nullable(),
});
export type MemoryState = z.infer<typeof StateSchema>;
type Listener = (event: "change" | "clear") => void;

export interface MemoryPersistence {
  read(accountId: string): Promise<MemoryState>;
  /** Mutate only the supplied snapshot, synchronously. Throwing rolls back the whole change. */
  transact<T>(accountId: string, change: (state: MemoryState) => T): Promise<T>;
  subscribe(accountId: string, listener: Listener): () => void;
}

export interface RuntimeMemoryPersistence extends MemoryPersistence {
  clearOwner(accountId: string): Promise<void>;
  clearAll(): Promise<void>;
  withStorageDeletion(operation: () => Promise<void>): Promise<void>;
}

const Owner = z.string().uuid();
function assertOwner(owner: string) {
  if (!Owner.safeParse(owner).success) throw new Error("invalid-memory-owner");
}

function checkedState(owner: string, value: unknown): MemoryState {
  const result = StateSchema.safeParse(value);
  if (!result.success) throw new Error("invalid-memory-state");
  // The local draft may differ from its live server counterpart. Neither may survive deletion.
  for (const records of [result.data.cards, result.data.unresolved]) {
    const ids = new Set<string>();
    for (const record of [...records, ...result.data.tombstones]) {
      const id = record.id.toLowerCase();
      if (record.ownerAccountId !== owner || ids.has(id)) throw new Error("invalid-memory-state");
      ids.add(id);
    }
  }
  return result.data;
}

function decode(owner: string, raw: string | null): MemoryState {
  if (raw === null) return { cards: [], tombstones: [], pending: [], retry: [], unresolved: [], cursor: null };
  try {
    const { ownerAccountId, state } = JSON.parse(raw);
    if (ownerAccountId === owner) return checkedState(owner, state);
  } catch { /* Do not surface fragments from the JSON parser or malformed rows. */ }
  throw new Error("invalid-memory-state");
}

/** All handles to the same file must invalidate in-flight work before a wipe starts. */
class Lifecycle {
  readonly listeners = new Map<string, Set<Listener>>();
  readonly clearing = new Set<{ owner?: string }>();

  subscribe(owner: string, listener: Listener) {
    assertOwner(owner);
    for (const clear of this.clearing) {
      if (!clear.owner || clear.owner === owner) throw new Error("memory-clear-in-progress");
    }
    const listeners = this.listeners.get(owner) ?? new Set<Listener>();
    listeners.add(listener);
    this.listeners.set(owner, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && this.listeners.get(owner) === listeners) this.listeners.delete(owner);
    };
  }

  notify(owner: string, event: "change" | "clear") {
    for (const listener of [...this.listeners.get(owner) ?? []]) {
      try { listener(event); } catch { /* One observer must not block cleanup or other observers. */ }
    }
  }

  async clear(operation: () => Promise<void>, owner?: string) {
    const token = owner === undefined ? {} : { owner };
    this.clearing.add(token);
    try {
      for (const id of owner === undefined ? [...this.listeners.keys()] : [owner]) this.notify(id, "clear");
      await operation();
    } finally {
      this.clearing.delete(token);
    }
  }
}

const lifecycles = new WeakMap<object, Lifecycle>();
type Visit<T> = (raw: string | null) => { value: T; write?: string };

abstract class AccountMemoryPersistence implements RuntimeMemoryPersistence {
  protected readonly lifecycle: Lifecycle;
  constructor(identity: object) {
    this.lifecycle = lifecycles.get(identity) ?? new Lifecycle();
    lifecycles.set(identity, this.lifecycle);
  }

  protected abstract visit<T>(owner: string, visit: Visit<T>): Promise<T>;
  protected abstract remove(owner?: string): Promise<void>;

  subscribe(owner: string, listener: Listener) {
    return this.lifecycle.subscribe(owner, listener);
  }

  read(owner: string) {
    return this.access(owner, state => state, false);
  }

  transact<T>(owner: string, change: (state: MemoryState) => T) {
    return this.access(owner, change, true);
  }

  private async access<T>(owner: string, change: (state: MemoryState) => T, writable: boolean) {
    let cleared = false;
    let changed = false;
    const unsubscribe = this.subscribe(owner, event => { if (event === "clear") cleared = true; });
    const guard = () => { if (cleared) throw new Error("memory-cleared"); };
    try {
      const result = await this.visit(owner, raw => {
        guard();
        const state = decode(owner, raw);
        const value = change(state);
        if (typeof (value as PromiseLike<unknown> | null)?.then === "function") {
          throw new Error("async-memory-transaction");
        }
        guard();
        if (!writable) return { value };
        const write = JSON.stringify({ ownerAccountId: owner, state: checkedState(owner, state) });
        changed = raw !== write && (raw !== null || state.cards.length > 0 || state.tombstones.length > 0
          || state.pending.length > 0 || state.retry.length > 0 || state.unresolved.length > 0 || state.cursor !== null);
        return changed ? { value, write } : { value };
      });
      guard();
      if (changed) this.lifecycle.notify(owner, "change");
      return result;
    } finally {
      unsubscribe();
    }
  }

  async clearOwner(owner: string) {
    assertOwner(owner);
    await this.lifecycle.clear(() => this.remove(owner), owner);
  }

  clearAll() {
    return this.lifecycle.clear(() => this.remove());
  }

  abstract withStorageDeletion(operation: () => Promise<void>): Promise<void>;
}

/** Expo Go must not fall back to the plaintext development journal database. */
export class InMemoryMemoryPersistence extends AccountMemoryPersistence {
  private readonly rows = new Map<string, string>();
  constructor() { super({}); }

  protected async visit<T>(owner: string, visit: Visit<T>) {
    const { value, write } = visit(this.rows.get(owner) ?? null);
    if (write !== undefined) this.rows.set(owner, write);
    return value;
  }

  protected async remove(owner?: string) {
    if (owner === undefined) this.rows.clear();
    else this.rows.delete(owner);
  }

  withStorageDeletion(operation: () => Promise<void>) {
    return this.lifecycle.clear(async () => {
      this.rows.clear();
      await operation();
    });
  }
}

export class SqlMemoryPersistence extends AccountMemoryPersistence {
  constructor(private readonly database: TransactionalEncryptedDatabaseManager) {
    super(database.coordinationIdentity ?? database);
  }

  protected visit<T>(owner: string, visit: Visit<T>) {
    return this.database.withTransaction(async connection => {
      const row = await connection.getFirstAsync<{ payload_json: string }>(
        "SELECT payload_json FROM memory_sync_state WHERE owner_account_id=?", owner,
      );
      const { value, write } = visit(row?.payload_json ?? null);
      if (write !== undefined) {
        await connection.runAsync(
          `INSERT INTO memory_sync_state (owner_account_id, payload_json) VALUES (?, ?)
           ON CONFLICT(owner_account_id) DO UPDATE SET payload_json=excluded.payload_json`, owner, write,
        );
      }
      return value;
    });
  }

  protected async remove(owner?: string) {
    await this.database.withTransaction(connection => owner === undefined
      ? connection.runAsync("DELETE FROM memory_sync_state")
      : connection.runAsync("DELETE FROM memory_sync_state WHERE owner_account_id=?", owner));
  }

  withStorageDeletion(operation: () => Promise<void>) {
    // The encrypted file itself is removed, even when opening it is impossible.
    return this.lifecycle.clear(operation);
  }
}
