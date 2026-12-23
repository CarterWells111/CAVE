import type { MemoryCard, MemoryMutation } from "@cave/contracts/v2";
import { caveV2Examples } from "@cave/contracts/v2/examples";
import { createMemoryStore, InMemoryMemoryPersistence, type MemoryStore } from "../memory-storage";
import { createMemoryLibrary, memoryView } from "./memory-library";

const owner = caveV2Examples.syncResponse.ownerAccountId;
const card = caveV2Examples.syncResponse.changes[0] as MemoryCard;

function setup() {
  let current = card;
  const changes: MemoryMutation[] = [];
  const store: MemoryStore = {
    list: async () => [current, { ...card, id: "foreign", ownerAccountId: "other" }],
    listForAI: async () => [current],
    listConflicts: async () => [],
    discardConflict: jest.fn(),
    async mutate(op) {
      changes.push(op);
      current = {
        ...current, version: current.version + 1,
        ...(op.kind === "update" ? op.draft : {}),
        ...(op.kind === "set-access" ? { aiEnabled: op.aiEnabled } : {}),
      };
      return current;
    },
    sync: async () => ({ conflicts: [] }),
    subscribe: () => () => {},
    invalidate: jest.fn(),
  };
  const library = createMemoryLibrary(owner, store, () => "unused");
  return { library, store, changes };
}

test("only the owner can inspect timeline content; projections omit people and device state", async () => {
  const { library } = setup();
  const published = new Promise<void>(resolve => library.subscribe(() => {
    if (!library.read().loading) resolve();
  }));
  library.refresh();
  await published;
  expect(library.read().memories).toEqual([memoryView(card)]);
  const item = library.read().memories[0]!;
  expect(item.category).toBe("边界与偏好");
  expect(item.timeline[0]?.text).toBe(card.timeline[0]?.content);
  expect(item).not.toHaveProperty("people");
  library.dispose();
});

test("a combined edit revokes first, rechecks the revision and never replays stale UI state", async () => {
  const { library, changes } = setup();
  const invalidate = jest.fn();
  library.subscribeMemories(invalidate);
  const item = memoryView(card);
  await library.updateMemory(item.id, item.revision, { ...item, aiEnabled: false, summary: "我已改变主意。" });
  expect(invalidate).toHaveBeenCalled();
  expect(changes).toMatchObject([
    { kind: "set-access", aiEnabled: false, baseVersion: 1 },
    { kind: "update", baseVersion: 2, draft: { summary: "我已改变主意。" } },
  ]);
  await expect(library.updateMemory(item.id, item.revision, item)).rejects.toThrow();
  expect(await library.selectMemories(card.summary)).toEqual([]);
  expect(changes).toHaveLength(2);
  library.dispose();
});

test("a corrected name cannot reappear via hidden model metadata", async () => {
  const { library, changes } = setup();
  const item = memoryView(card);
  await library.updateMemory(item.id, item.revision, {
    ...item, title: "和小禾一起散步", summary: "我和小禾约好晚上一起散步。",
    timeline: item.timeline.map(line => ({ ...line, text: "我和小禾约好散步。" })),
  });
  expect(changes).toMatchObject([{ kind: "update", draft: { people: [] } }]);
  const sent = await library.selectMemories("我和小禾约好晚上一起散步。");
  expect(sent).toHaveLength(1);
  expect(JSON.stringify(sent)).not.toContain("小雨");
  library.dispose();
});

test("offline changes sync after connectivity returns and retries stop on disposal", async () => {
  jest.useFakeTimers();
  const { library, store } = setup();
  try {
    const sync = jest.spyOn(store, "sync").mockRejectedValueOnce(new Error("offline"));
    await library.selectMemories(card.summary);
    expect(library.read().syncNotice).toBeTruthy();
    await jest.advanceTimersByTimeAsync(5000);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(library.read().syncNotice).toBeNull();
    sync.mockRejectedValueOnce(new Error("offline"));
    await library.selectMemories(card.summary);
    library.dispose();
    await jest.advanceTimersByTimeAsync(120000);
    expect(sync).toHaveBeenCalledTimes(3);
  } finally {
    library.dispose();
    jest.useRealTimers();
  }
});

test("failed sync and account switches prevent retrieval, even if matching text is cached", async () => {
  const { library, store } = setup();
  const selected = await library.selectMemories(card.summary);
  expect(selected).toHaveLength(1);
  expect(selected[0]).not.toHaveProperty("timeline");
  store.sync = async () => { throw new Error("offline"); };
  expect(await library.selectMemories(card.summary)).toEqual([]);
  expect(library.read().syncNotice).toBeTruthy();
  library.dispose();
  expect(store.invalidate).toHaveBeenCalled();
  expect(await library.selectMemories(card.summary)).toEqual([]);
});

test("a chat creates one event, appends its changes silently and respects a later revocation", async () => {
  let sequence = 0;
  const id = () => `20000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
  const persistence = new InMemoryMemoryPersistence();
  const store = createMemoryStore({
    persistence, accountId: owner, createRequestId: id, baseUrl: "https://test.invalid",
    getAccessToken: async () => "test-only",
    fetch: async (_, init) => {
      const request = JSON.parse(String(init?.body));
      // Echo the committed local version as a server acknowledgement.
      const { cards } = await persistence.read(owner);
      const push = request.mutations.length > 0;
      const result = {
        contractVersion: "2", requestId: request.requestId, ownerAccountId: owner,
        cursor: String(cards[0]?.version ?? 0), hasMore: push, conflicts: [], changes: push ? cards : [],
      };
      return new Response(JSON.stringify(result), { status: 200 });
    },
  });
  const library = createMemoryLibrary(owner, store, id);
  try {
    const first = "我和小雨每周六上陶艺课。";
    const created = await library.applyProposal({
      kind: "create", draft: { title: "陶艺课", summary: first, category: "experiences", people: ["小雨"],
        timeline: [{ id: id(), content: first, date: "2026-04-15" }] },
    }, [], first);
    expect(created).toMatchObject({ kind: "created", title: "陶艺课" });
    const change = "我和小雨的陶艺课改到每周日。";
    const sent = await library.selectMemories(change);
    expect(sent).toHaveLength(1);
    const update = {
      kind: "update" as const, id: created!.id, baseVersion: 1, summary: change,
      entry: { id: id(), date: "2026-04-16", content: change },
    };
    expect(await library.applyProposal(update, sent, change)).toBeNull();
    const [updated] = await store.list();
    expect(updated).toMatchObject({ version: 2, summary: change, id: created!.id });
    expect(updated!.timeline).toHaveLength(2);
    const item = memoryView(updated!);
    await library.updateMemory(item.id, item.revision, { ...item, aiEnabled: false });
    expect(await library.selectMemories(change)).toEqual([]);
    expect(await library.applyProposal(update, sent, change)).toBeNull();
    expect(await store.list()).toMatchObject([{ version: 3, aiEnabled: false }]);
  } finally {
    library.dispose();
  }
});
