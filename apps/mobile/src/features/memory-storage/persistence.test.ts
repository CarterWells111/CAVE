/** @jest-environment node */
import { createSqliteFileHarness } from "../../test/storage/sqlite-file-harness";
import {
  InMemoryMemoryPersistence, SqlMemoryPersistence, type MemoryState,
} from "./persistence";

const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const id = "00000000-0000-4000-8000-00000000000a";
const deletedId = "00000000-0000-4000-8000-00000000000b";
const date = "2026-01-01T00:00:00Z";
const empty = { cards: [], tombstones: [], pending: [], retry: [], unresolved: [], cursor: null };
function seed(state: MemoryState, ownerAccountId = owner) {
  state.cards.push({
    id, ownerAccountId, title: "合成标题", category: "growth", summary: "合成摘要", people: [],
    timeline: [{ id, date: "2026-01-01", content: "合成记录" }],
    version: 2, aiEnabled: false, createdAt: date, updatedAt: date,
  });
  state.tombstones.push({ id: deletedId, ownerAccountId, version: 2, deletedAt: date });
  state.pending.push({ kind: "set-access", id, aiEnabled: false, baseVersion: 1 });
  state.retry.push({ id, requestId: "00000000-0000-4000-8000-00000000000c" });
  state.unresolved.push({ ...state.cards[0]!, summary: "本机修改" });
  state.cursor = "1";
}

const active: ReturnType<typeof createSqliteFileHarness>[] = [];
function file() {
  const h = createSqliteFileHarness();
  active.push(h);
  return h;
}
afterEach(() => { for (const h of active.splice(0)) h.cleanup(); });

describe.each(["demo", "sqlite"])("%s memory persistence", mode => {
  function storage() {
    return mode === "demo" ? new InMemoryMemoryPersistence() : new SqlMemoryPersistence(file().manager());
  }

  test("isolates account snapshots, deletes only the requested owner, and notifies on real changes", async () => {
    const p = storage();
    const events: string[] = [];
    p.subscribe(owner, event => events.push(event));
    await p.transact(owner, () => undefined);
    await p.transact(owner, seed);
    await p.transact(owner, () => undefined);
    const copy = await p.read(owner);
    copy.cards.length = 0;
    expect((await p.read(owner)).cards).toHaveLength(1);
    expect(await p.read(other)).toEqual(empty);
    await p.transact(other, state => seed(state, other));
    expect(events).toEqual(["change"]);
    await p.clearOwner(owner);
    expect(events).toEqual(["change", "clear"]);
    expect(await p.read(owner)).toEqual(empty);
    expect((await p.read(other)).cards[0]?.ownerAccountId).toBe(other);
    await p.clearAll();
    expect(await p.read(other)).toEqual(empty);
  });

  test("rejects malformed or mixed-owner records and rolls back the whole mutation", async () => {
    const p = storage();
    await expect(p.read("")).rejects.toThrow("invalid-memory-owner");
    await expect(p.transact(owner, state => seed(state, other))).rejects.toThrow("invalid-memory-state");
    await expect(p.transact(owner, state => {
      seed(state);
      state.tombstones[0]!.id = id.toUpperCase();
    })).rejects.toThrow("invalid-memory-state");
    await expect(p.transact(owner, state => {
      seed(state);
      state.unresolved[0]!.ownerAccountId = other;
    })).rejects.toThrow("invalid-memory-state");
    await expect(p.transact(owner, state => {
      seed(state);
      state.unresolved[0]!.id = deletedId.toUpperCase();
    })).rejects.toThrow("invalid-memory-state");
    await expect(p.transact(owner, state => {
      seed(state);
      throw new Error("synthetic");
    })).rejects.toThrow("synthetic");
    await expect(p.transact(owner, async state => { seed(state); })).rejects.toThrow("async-memory-transaction");
    expect(await p.read(owner)).toEqual(empty);
  });
});

test("separate managers serialize read-modify-write, persist the outbox, and roll back failed disk writes", async () => {
  const h = file();
  const first = new SqlMemoryPersistence(h.manager());
  const second = new SqlMemoryPersistence(h.manager());
  const observer = jest.fn();
  first.subscribe(owner, observer);
  await first.transact(owner, seed);
  await Promise.all([first, second].map(p => p.transact(owner, state => {
    state.cursor = String(Number(state.cursor) + 1);
  })));
  const before = await first.read(owner);
  expect(before.cursor).toBe("3");
  expect(observer).toHaveBeenCalledTimes(3);
  h.setFault((operation, sql) => {
    if (operation === "run-after" && sql.startsWith("INSERT INTO memory_sync_state")) throw new Error("synthetic-disk");
  });
  await expect(second.transact(owner, state => {
    state.cursor = "4";
    state.pending.length = 0;
  })).rejects.toThrow("synthetic-disk");
  expect(observer).toHaveBeenCalledTimes(3);
  h.setFault();
  await h.manager().close();
  expect(await new SqlMemoryPersistence(h.manager()).read(owner)).toEqual(before);
});

test("deletion invalidates queued work across managers and locks out writes until file deletion finishes", async () => {
  const h = file();
  const first = new SqlMemoryPersistence(h.manager());
  const second = new SqlMemoryPersistence(h.manager());
  const observer = jest.fn();
  first.subscribe(owner, observer);
  const queued = first.transact(owner, seed);
  const clear = second.clearOwner(owner);
  expect(observer).toHaveBeenCalledWith("clear");
  await expect(queued).rejects.toThrow("memory-cleared");
  await clear;
  expect(await first.read(owner)).toEqual(empty);
  await second.withStorageDeletion(async () => {
    await expect(first.transact(owner, seed)).rejects.toThrow("memory-clear-in-progress");
    await h.manager().removeDatabaseFiles();
  });
  expect(observer).toHaveBeenCalledTimes(2);
});

test("rejects swapped or corrupted snapshots without disclosing malformed text", async () => {
  const h = file();
  const p = new SqlMemoryPersistence(h.manager());
  await p.transact(owner, seed);
  const db = await h.manager().initialize();
  await db.runAsync("UPDATE memory_sync_state SET owner_account_id=?", other);
  await expect(p.read(other)).rejects.toThrow(/^invalid-memory-state$/u);
  await db.runAsync("UPDATE memory_sync_state SET payload_json=?", "synthetic-secret");
  await expect(p.read(other)).rejects.toThrow(/^invalid-memory-state$/u);
  await p.clearOwner(other);
  expect(await p.read(other)).toEqual(empty);
});
