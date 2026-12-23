import { randomUUID } from "node:crypto";
import type { MemoryCard, MemorySyncRequest, MemorySyncResponse } from "@cave/contracts/v2";
import { caveV2Examples } from "@cave/contracts/v2/examples";
import { createMemoryStore, InMemoryMemoryPersistence, type MemoryStoreOptions } from "./index";

const { syncRequest, syncResponse, conflictRequest, conflictResponse } = caveV2Examples;
const card = syncResponse.changes[0] as MemoryCard;
const { ownerAccountId: accountId, id } = card;
const create = syncRequest.mutations[0]!;
const edit = conflictRequest.mutations[0]!;
const other = randomUUID();
const tombstone = { id, ownerAccountId: accountId, version: 2, deletedAt: card.updatedAt };
const revoked = { ...card, version: 2, aiEnabled: false };
const baseUrl = "https://sync.example.test";
type Page = Partial<MemorySyncResponse>;
type Handler = (request: MemorySyncRequest) => Page | Promise<Page>;

function setup(handle: Handler, options: Partial<MemoryStoreOptions> = {}) {
  const persistence = options.persistence ?? new InMemoryMemoryPersistence();
  const requests: MemorySyncRequest[] = [];
  const getAccessToken = jest.fn(async () => "test-credential");
  const fetch = jest.fn(async (_url: unknown, init?: RequestInit): Promise<Response> => {
    const request: MemorySyncRequest = JSON.parse(String(init?.body));
    requests.push(request);
    const result = await handle(request);
    return { ok: true, json: async () => ({
      ...syncResponse, changes: [], requestId: request.requestId, ...result,
    }) } as Response;
  });
  const store = createMemoryStore({
    accountId, persistence, baseUrl, getAccessToken, createRequestId: randomUUID, fetch, ...options,
  });
  return { store, requests, persistence, getAccessToken, fetch };
}

function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { resolve, promise };
}

test("offline edits stay scoped, exclude pending cards from AI and retry the same request after restart", async () => {
  const offline = setup(() => { throw new Error("private content"); });
  const { store, persistence } = offline;
  const notify = jest.fn();
  const unsubscribe = store.subscribe(notify);
  await store.mutate(create);
  expect(notify).toHaveBeenCalledTimes(1);
  unsubscribe();
  await expect(store.sync()).rejects.toThrow("memory-sync-unavailable");
  await store.mutate(edit);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(await store.listForAI()).toEqual([]);
  expect((await store.list())[0]?.version).toBe(2);
  expect(await setup(() => ({}), { accountId: other, persistence }).store.list()).toEqual([]);
  store.invalidate();

  const latest = (await persistence.read(accountId)).cards[0]!;
  const online = setup(({ mutations }) => {
    if (mutations[0]?.kind === "create") return { changes: [card], cursor: "push" };
    if (mutations[0]?.kind === "update") return { changes: [latest], cursor: "push" };
    return {};
  }, { persistence });
  await online.store.sync();
  expect(offline.requests[0]).toEqual(online.requests[0]);
  expect(online.requests.map(r => r.cursor)).toEqual([null, null, null]);
  expect(online.requests[0]).not.toHaveProperty("ownerAccountId");
  expect(online.getAccessToken).toHaveBeenCalledWith(accountId);
  expect(online.fetch).toHaveBeenCalledWith(baseUrl + "/v2/memories/sync", expect.objectContaining({
    method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
    headers: { Authorization: "Bearer test-credential", "Content-Type": "application/json" },
  }));
  expect(await online.store.listForAI()).toEqual([latest]);
  expect((await persistence.read(accountId)).retry).toEqual([]);
});

test("pulls every page and never accepts stale grants or reused tombstones", async () => {
  const { store, requests } = setup(({ cursor }) => {
    if (!cursor) return { changes: [revoked], cursor: "one", hasMore: true };
    if (cursor === "one") return { changes: [card], cursor: "two" };
    if (cursor === "two") return { changes: [tombstone], cursor: "three", hasMore: true };
    return { changes: [{ ...card, version: 4 }], cursor: "four" };
  });
  await store.sync();
  expect(await store.list()).toEqual([revoked]);
  await expect(store.mutate({ kind: "set-access", id, baseVersion: 1, aiEnabled: true })).rejects.toThrow("conflict");
  await store.sync();
  expect(requests.map(request => request.cursor)).toEqual([null, "one", "two", "three"]);
  expect(await store.list()).toEqual([]);
  await expect(store.mutate(create)).rejects.toThrow("deleted");
});

test("an incomplete pull keeps offline reading available but cannot authorize AI", async () => {
  let interrupted = true;
  const { store, requests } = setup(({ cursor }) => {
    if (!cursor) return { changes: [card], cursor: "next", hasMore: true };
    if (interrupted) throw new Error("offline");
    return { cursor: "last" };
  });
  await expect(store.sync()).rejects.toThrow("memory-sync-unavailable");
  expect(await store.list()).toEqual([card]);
  expect(await store.listForAI()).toEqual([]);
  interrupted = false;
  await store.sync();
  expect(requests[1]).toEqual(requests[2]);
  expect(await store.listForAI()).toEqual([card]);
});

test("a late create receipt cannot replace a local delete or send the stale edits", async () => {
  const started = deferred<void>();
  const reply = deferred<Page>();
  const { store, requests, persistence } = setup(({ mutations }) => {
    if (mutations[0]?.kind === "create") { started.resolve(); return reply.promise; }
    return mutations.length ? { changes: [tombstone] } : { changes: [card] };
  });
  await store.mutate(create);
  const syncing = store.sync();
  await started.promise;
  await store.mutate(edit);
  await store.mutate({ kind: "delete", id, baseVersion: 1 });
  expect((await persistence.read(accountId)).pending).toEqual([{ kind: "delete", id, baseVersion: 2 }]);
  reply.resolve({ changes: [card] });
  await syncing;
  expect(requests.map(r => r.mutations[0]?.kind)).toEqual(["create", "delete", undefined]);
  expect(await store.list()).toEqual([]);
  expect(JSON.stringify(await persistence.read(accountId))).not.toContain(card.title);
});

test("deletion while auth is pending cancels the original upload before fetch", async () => {
  const started = deferred<void>();
  const token = deferred<string>();
  const { store, requests } = setup(({ mutations }) => mutations.length ? { changes: [tombstone] } : {}, {
    getAccessToken: async () => { started.resolve(); return token.promise; },
  });
  await store.mutate(create);
  const syncing = store.sync();
  await started.promise;
  await store.mutate({ kind: "delete", id, baseVersion: 1 });
  token.resolve("test-credential");
  await syncing;
  expect(requests.map(r => r.mutations[0]?.kind)).toEqual(["delete", undefined]);
});

test("a lost enabled create response cannot defeat a later offline revocation", async () => {
  const { store, requests } = setup(({ mutations }) => {
    if (mutations[0]?.kind === "create") {
      return { conflicts: [{ id, reason: "version", current: { ...card, aiEnabled: true } }] };
    }
    return { changes: [revoked] };
  });
  await store.mutate(create);
  await store.mutate({ kind: "set-access", id, baseVersion: 1, aiEnabled: false });
  await store.sync();
  expect(requests[0]?.mutations[0]).toMatchObject({ kind: "create", aiEnabled: false });
  expect(requests[1]?.mutations[0]).toMatchObject({ kind: "set-access", aiEnabled: false });
  expect(await store.list()).toEqual([revoked]);
  expect(await store.listForAI()).toEqual([]);
});

test("remote revocation defeats pending edits and an obsolete re-enable", async () => {
  const { store } = setup(({ mutations }) => mutations.length ? { conflicts: conflictResponse.conflicts } : { changes: [card] });
  await store.sync();
  await store.mutate(edit);
  await store.mutate({ kind: "set-access", id, baseVersion: 2, aiEnabled: true });
  expect((await store.sync()).conflicts).toEqual(conflictResponse.conflicts);
  expect(await store.list()).toEqual([conflictResponse.conflicts[0]!.current]);
  expect(await store.listForAI()).toEqual([]);
  expect(await store.listConflicts()).toEqual([]);
});

test.each(["discard", "edit", "delete", "remote delete"])(
  "a disabled edit conflict survives restart and newer pulls until %s", async action => {
    if (edit.kind !== "update") throw new Error("fixture");
    const update = { ...edit, baseVersion: 2, draft: { ...edit.draft, title: "private local edit" } };
    const remote = { ...revoked, title: "other device", version: 3, aiEnabled: false as const };
    const { store, persistence } = setup(() => ({ changes: [revoked] }));
    await store.sync();
    const local = await store.mutate(update);
    store.invalidate();

    const online = setup(({ mutations }) => mutations.length
      ? { conflicts: [{ id, reason: "access-revoked", current: remote }] } : { changes: [remote] }, { persistence });
    await online.store.sync();
    expect(online.requests.flatMap(request => request.mutations)).toEqual([update]);
    expect((await persistence.read(accountId)).privateEditIds).toBeUndefined();
    expect(await online.store.list()).toEqual([remote]);
    expect(await online.store.listConflicts()).toEqual([{ local, current: remote }]);
    expect(await online.store.listForAI()).toEqual([]);
    online.store.invalidate();

    const current = { ...remote, title: "newer remote edit", version: 4 };
    const removed = { ...tombstone, version: 5 };
    let deleted = false;
    const restarted = setup(({ mutations }) => {
      const item = mutations[0];
      if (item?.kind === "update") return { changes: [{ ...current, ...item.draft, version: 5 }] };
      return { changes: [deleted ? removed : current] };
    }, { persistence });
    await restarted.store.sync();
    expect(await restarted.store.listConflicts()).toEqual([{ local, current }]);
    expect(restarted.requests.flatMap(request => request.mutations)).toEqual([]);
    await expect(restarted.store.discardConflict(id, 3)).rejects.toThrow("conflict");
    if (action === "discard") await restarted.store.discardConflict(id, 4);
    if (action === "edit") {
      await restarted.store.mutate({ ...update, baseVersion: 4 });
      await restarted.store.sync();
      expect(await restarted.store.list()).toMatchObject([{ aiEnabled: false, title: update.draft.title }]);
    }
    if (action === "delete") await restarted.store.mutate({ kind: "delete", id, baseVersion: 4 });
    if (action === "remote delete") { deleted = true; await restarted.store.sync(); }
    expect(await restarted.store.listConflicts()).toEqual([]);
    expect(await restarted.store.listForAI()).toEqual([]);
    if (action !== "edit") expect(JSON.stringify(await persistence.read(accountId))).not.toContain(update.draft.title);
  },
);

test.each(["revoke", "grant"])("a queued %s cannot lose or expose a disabled edit", async permission => {
  if (edit.kind !== "update") throw new Error("fixture");
  const current = { ...revoked, version: 3, aiEnabled: false as const };
  const { store, requests } = setup(({ mutations, cursor }) => mutations.length
    ? { conflicts: [{ id, reason: "access-revoked", current }] }
    : { changes: [cursor ? current : revoked] });
  await store.sync();
  await store.mutate({ ...edit, baseVersion: 2 });
  await store.mutate({ kind: "set-access", id, aiEnabled: permission === "grant", baseVersion: 3 });
  await store.sync();
  expect(await store.listConflicts()).toMatchObject([{ local: { ...edit.draft, aiEnabled: false }, current }]);
  expect(await store.list()).toEqual([current]);
  expect(await store.listForAI()).toEqual([]);
  expect(requests.flatMap(request => request.mutations)).toHaveLength(1);
});

test("revoking after an enabled edit does not recategorize it as a private manual edit", async () => {
  const { store } = setup(({ mutations }) => mutations.length
    ? { conflicts: conflictResponse.conflicts } : { changes: [card] });
  await store.sync();
  await store.mutate(edit);
  await store.mutate({ kind: "set-access", id, aiEnabled: false, baseVersion: 2 });
  await store.sync();
  expect(await store.listConflicts()).toEqual([]);
  expect(await store.listForAI()).toEqual([]);
});

test("an unresolved private draft blocks AI even after a remote grant and survives a fresh revoke", async () => {
  if (edit.kind !== "update") throw new Error("fixture");
  const remote = { ...revoked, version: 3, aiEnabled: false as const };
  let latest: MemoryCard = revoked;
  const { store } = setup(({ mutations }) => mutations.length
    ? { conflicts: [{ id, reason: "access-revoked", current: remote }] } : { changes: [latest] });
  await store.sync();
  const local = await store.mutate({ ...edit, baseVersion: 2 });
  latest = remote;
  await store.sync();
  for (const next of [{ ...card, version: 4 }, { ...revoked, version: 5 }]) {
    latest = next;
    await store.sync();
    expect(await store.listConflicts()).toEqual([{ local, current: latest }]);
    expect(await store.listForAI()).toEqual([]);
  }
});

test("offline revocation overtakes queued edits and subsequent manual changes keep their wire versions", async () => {
  const { store, requests } = setup(({ mutations }) => {
    const item = mutations[0];
    if (!item) return { changes: [card] };
    if (item.kind === "set-access") return { changes: [revoked] };
    if (item.kind !== "update") throw new Error("unexpected");
    return { changes: [{ ...revoked, ...item.draft, version: item.baseVersion + 1 }] };
  });
  if (edit.kind !== "update") throw new Error("fixture");
  await store.sync();
  await store.mutate(edit);
  await store.mutate({ ...edit, baseVersion: 2, draft: { ...edit.draft, title: "second" } });
  await store.mutate({ kind: "set-access", id, baseVersion: 3, aiEnabled: false });
  await store.mutate({ ...edit, baseVersion: 4, draft: { ...edit.draft, title: "third" } });
  await store.sync();
  expect(requests.flatMap(r => r.mutations.map(m => [m.kind, m.baseVersion]))).toEqual([
    ["set-access", 1], ["update", 2], ["update", 3],
  ]);
  expect(await store.list()).toMatchObject([{ title: "third", aiEnabled: false }]);
  expect(await store.listForAI()).toEqual([]);
});

test("a later grant on replay generates a fresh revoke instead of reviving the card", async () => {
  const { store, requests } = setup(({ mutations }) => {
    const item = mutations[0];
    if (!item) return { changes: [card] };
    if (item.baseVersion === 1) {
      return { conflicts: [{ id, reason: "version", current: { ...card, aiEnabled: true, version: 3 } }] };
    }
    return { changes: [{ ...revoked, version: 4 }] };
  });
  await store.sync();
  await store.mutate({ kind: "set-access", id, baseVersion: 1, aiEnabled: false });
  await store.sync();
  expect(requests[1]?.requestId).not.toEqual(requests[2]?.requestId);
  expect(requests[2]?.mutations).toEqual([{ id, kind: "set-access", baseVersion: 3, aiEnabled: false }]);
  expect(await store.list()).toMatchObject([{ version: 4, aiEnabled: false }]);
});

test.each(["discard", "delete", "remote delete", "edit"])("keeps a version conflict across restart until %s", async action => {
  const current = { ...card, version: 3, aiEnabled: true as const };
  const { store, persistence } = setup(({ mutations }) => mutations.length
    ? { conflicts: [{ id, reason: "version", current }] } : { changes: [card] });
  await store.sync();
  const local = await store.mutate(edit);
  await store.sync();
  store.invalidate();
  const restarted = setup(() => ({ changes: [tombstone] }), { persistence }).store;
  expect(await restarted.listConflicts()).toEqual([{ local, current }]);
  expect(await restarted.listForAI()).toEqual([]);
  await expect(restarted.discardConflict(id, 2)).rejects.toThrow("conflict");
  if (action === "discard") await restarted.discardConflict(id, 3);
  if (action === "delete") await restarted.mutate({ kind: "delete", id, baseVersion: 3 });
  if (action === "remote delete") await restarted.sync();
  if (action === "edit" && edit.kind === "update") await restarted.mutate({ ...edit, baseVersion: 3 });
  expect(await restarted.listConflicts()).toEqual([]);
});

test.each(["invalidate", "clear"])("discards late responses after %s", async action => {
  const persistence = new InMemoryMemoryPersistence();
  const started = deferred<void>();
  const reply = deferred<Page>();
  const { store } = setup(() => { started.resolve(); return reply.promise; }, { persistence });
  const syncing = store.sync();
  expect(store.sync()).toBe(syncing);
  await started.promise;
  if (action === "clear") await persistence.clearOwner(accountId);
  else store.invalidate();
  reply.resolve({ changes: [card] });
  await expect(syncing).rejects.toThrow();
  await expect(store.list()).rejects.toThrow("memory-invalidated");
  expect((await persistence.read(accountId)).cards).toEqual([]);
});

test.each<Page>([
  { ownerAccountId: other }, { requestId: other }, { changes: [{ ...card, ownerAccountId: other }] }, {},
])("rejects a mismatched or missing receipt and retains the queue", async badPage => {
  const { store, persistence } = setup(() => badPage);
  await store.mutate(create);
  await expect(store.sync()).rejects.toThrow();
  expect((await persistence.read(accountId)).pending).toEqual([create]);
});

test("uses the same development LAN and release restrictions as the app gateway", async () => {
  const development = __DEV__;
  const lan = "http://192.168.1.23:8787";
  try {
    Object.assign(globalThis, { __DEV__: true });
    const dev = setup(() => ({}), { baseUrl: lan });
    await dev.store.sync();
    expect(dev.fetch.mock.calls[0]?.[0]).toBe(lan + "/v2/memories/sync");
    Object.assign(globalThis, { __DEV__: false });
    const release = setup(() => ({}), { baseUrl: lan });
    await expect(release.store.sync()).rejects.toThrow("memory-endpoint-invalid");
    expect(release.fetch).not.toHaveBeenCalled();
    expect(release.getAccessToken).not.toHaveBeenCalled();
  } finally {
    Object.assign(globalThis, { __DEV__: development });
  }
});
