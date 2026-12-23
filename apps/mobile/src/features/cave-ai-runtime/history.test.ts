/** @jest-environment node */
import { randomUUID } from "node:crypto";
import { createSqliteFileHarness } from "../../test/storage/sqlite-file-harness";
import { InMemoryAssistantHistoryRepository } from "../assistant/history/in-memory-assistant-history-repository";
import { SqlAssistantHistoryRepository } from "../assistant/history/sql-assistant-history-repository";
import { createCaveHistory, type LocalSession } from "./history";

const now = Date.parse("2026-01-02T03:04:05Z");
const at = new Date(now).toISOString();
const empty = { active: null, opened: false, history: [] };
function session(): LocalSession {
  return {
    id: randomUUID(), lastActivityAt: now,
    messages: [
      { id: randomUUID(), role: "assistant", text: "你好", createdAt: at, replay: false },
      { id: randomUUID(), role: "user", text: "我".repeat(2000), createdAt: at, replay: true },
      { id: randomUUID(), role: "assistant", text: "好".repeat(2000), createdAt: at, replay: true },
    ],
  };
}

test("round-trips full v2 messages through the original SQL schema, with owner-scoped first-open and history", async () => {
  const harness = createSqliteFileHarness();
  try {
    const db = harness.manager();
    const repo = new SqlAssistantHistoryRepository(db);
    const alice = createCaveHistory(repo, "a");
    const bob = createCaveHistory(repo, "b");
    const original = session();
    await alice.markOpened();
    expect(await alice.load(now)).toEqual({ ...empty, opened: true });
    expect(await bob.load(now)).toEqual(empty);
    await alice.save(original);
    await alice.markOpened();
    await bob.save({ ...original, messages: original.messages.slice(0, 1) });
    await db.close();
    const reopened = new SqlAssistantHistoryRepository(harness.manager());
    const saved = await createCaveHistory(reopened, "a").load(now + 3599999);
    expect(saved.active).toEqual(original);
    expect(saved.history).toHaveLength(1);
    expect(saved.history[0]?.messages).toEqual(original.messages.map(({ id, role, text }) => ({ id, role, text })));
    await reopened.clearOwner("b");
    expect(await createCaveHistory(reopened, "b").load(now)).toEqual(empty);
    expect((await createCaveHistory(reopened, "a").load(now)).active).toEqual(original);
  } finally { harness.cleanup(); }
});

test("new conversation is durable across SQLite restart and a late save cannot reopen the old thread", async () => {
  const harness = createSqliteFileHarness();
  try {
    const db = harness.manager();
    const repo = new SqlAssistantHistoryRepository(db);
    const store = createCaveHistory(repo, "a");
    const first = session();
    await Promise.all([store.save(first), store.startNew(first.id), store.save(first)]);
    await db.close();
    const reopened = createCaveHistory(new SqlAssistantHistoryRepository(harness.manager()), "a");
    const loaded = await reopened.load(now);
    expect(loaded.active).toBeNull();
    expect(loaded.opened).toBe(true);
    expect(loaded.history.map(item => item.id)).toEqual([first.id]);
  } finally { harness.cleanup(); }
});

test("starting fresh tolerates a failed marker overwrite and cannot undo an account clear", async () => {
  const repo = new InMemoryAssistantHistoryRepository();
  const store = createCaveHistory(repo, "a");
  const first = session();
  await store.save(first);
  jest.spyOn(repo, "save").mockRejectedValueOnce(new Error("temporary"));
  await store.startNew();
  const loaded = await createCaveHistory(repo, "a").load(now);
  expect(loaded.active).toBeNull();
  expect(loaded.opened).toBe(true);
  expect(loaded.history.map(row => row.id)).toEqual([first.id]);
  const pending = store.startNew();
  await repo.clearOwner("a");
  await pending;
  expect(await store.load(now)).toEqual(empty);
});

test("v1 is read-only even if recent, and a draft or journal payload is never imported", async () => {
  const repo = new InMemoryAssistantHistoryRepository();
  const id = randomUUID();
  await repo.save("a", {
    id, journeyId: "first-overnight", title: "旧会话", updatedAt: at, createdAt: at, draft: "草稿",
    turns: [{
      question: "嗨",
      response: {
        status: "ok", providerMode: "mock", message: "好呀", question: "想聊什么？", observations: [], sources: [],
        journalDraft: {
          protocol: "cave-journal-draft-v1", requestId: "draft", title: "手记", body: "内容", occurredAt: "2026-01-02",
        },
      },
    }],
  });
  const store = createCaveHistory(repo, "a");
  const snapshot = await store.load(now);
  expect(snapshot.opened).toBe(false);
  expect(snapshot.active).toBeNull();
  expect(snapshot.history[0]?.messages.map(line => line.text)).toEqual(["嗨", "好呀\n\n想聊什么？"]);
  await store.delete(id);
  expect(await store.load(now)).toEqual(empty);
});

test("only visible text and replay boundaries survive for memory and report turns", async () => {
  const repo = new InMemoryAssistantHistoryRepository();
  const store = createCaveHistory(repo, "a");
  const record = session();
  record.messages[2] = { ...record.messages[2]!, links: [{ kind: "reference", id: "memory", title: "不可回传" }] };
  record.messages.push({ id: randomUUID(), role: "assistant", text: "分析", createdAt: at, replay: false });
  const withContext = { ...record, reportContext: { raw: "报告正文" }, answers: ["私人回答"] };
  await store.save(withContext);
  expect(JSON.stringify(await repo.list("a"))).not.toMatch(/不可回传|报告正文|私人回答/u);
  const saved = await store.load(now);
  expect(saved.active?.messages.map(line => line.replay)).toEqual([false, true, false, false]);
  expect(saved.history[0]?.messages.at(-1)?.text).toBe("分析");
});

test.each([3600000, -1])("expired or future sessions stay archived after a clock change (%i ms)", async delta => {
  const store = createCaveHistory(new InMemoryAssistantHistoryRepository(), "a");
  await store.save(session());
  expect((await store.load(now + delta)).active).toBeNull();
  const snapshot = await store.load(now);
  expect(snapshot.active).toBeNull();
  expect(snapshot.history).toHaveLength(1);
});

test("deleting the current session never reactivates an older one or accepts a late save", async () => {
  const repo = new InMemoryAssistantHistoryRepository();
  const store = createCaveHistory(repo, "a");
  const first = session();
  const second = session();
  await Promise.all([store.save(first), store.save(second), store.delete(second.id), store.save(second)]);
  const snapshot = await createCaveHistory(repo, "a").load(now);
  expect(snapshot.active).toBeNull();
  expect(snapshot.opened).toBe(true);
  expect(snapshot.history.map(item => item.id)).toEqual([first.id]);
});

test("expiry cannot clear a newer pointer, accept a stale save or restore a cleared owner", async () => {
  const repo = new InMemoryAssistantHistoryRepository();
  const old = createCaveHistory(repo, "a");
  const next = createCaveHistory(repo, "a");
  const first = session();
  const second = session();
  await Promise.all([old.save(first), next.save(second), old.expire(first.id), old.save(first)]);
  expect((await next.load(now)).active).toEqual(second);
  const expiring = next.expire(second.id);
  await repo.clearOwner("a");
  await expiring;
  expect(await next.load(now)).toEqual(empty);
});

test("clearing during a pending write invalidates queued operations even after unmount", async () => {
  const repo = new InMemoryAssistantHistoryRepository();
  const store = createCaveHistory(repo, "a");
  const save = repo.save.bind(repo);
  const listener = jest.fn();
  const unsubscribe = store.subscribeToClear(listener);
  let release!: () => void;
  let ready!: () => void;
  const started = new Promise<void>(resolve => { ready = resolve; });
  const pause = new Promise<void>(resolve => { release = resolve; });
  repo.save = async (owner, row) => {
    if (row.turns.length) { ready(); await pause; }
    await save(owner, row);
  };
  const pending = Promise.all([store.save(session()), store.save(session()), store.markOpened()]);
  await started;
  unsubscribe();
  await repo.clearAll();
  const remounted = createCaveHistory(repo, "a").load(now);
  release();
  await pending;
  expect(await remounted).toEqual(empty);
  expect(await repo.list("a")).toEqual([]);
  expect(listener).not.toHaveBeenCalled();
});
