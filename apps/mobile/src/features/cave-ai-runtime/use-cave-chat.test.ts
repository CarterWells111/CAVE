import { act, renderHook } from "@testing-library/react-native";
import type { ChatRequest, ChatResponse, ChatUsage, MemoryContext } from "@cave/contracts/v2";
import { AppState, type AppStateStatus } from "react-native";
import { InMemoryAssistantHistoryRepository } from "../assistant/history/in-memory-assistant-history-repository";
import type { ReadyReport } from "../cave-bridge";
import { useCaveChat, type CaveChatOptions } from "./index";

let mockCounter = 0;
jest.mock("expo-crypto", () => ({
  randomUUID: () => `10000000-0000-4000-8000-${String(++mockCounter).padStart(12, "0")}`,
}));

const start = Date.parse("2026-02-17T09:00:00Z");
const hour = 3600_000;
const followUps = ["先说说我的顾虑", "有哪些可选的做法？", "我想练习表达边界"];
const accountId = "00000000-0000-4000-8000-000000000001";
const card: MemoryContext = {
  id: "00000000-0000-4000-8000-000000000003", version: 1, title: "成长",
  summary: "合成的记忆内容", people: [], category: "growth", aiEnabled: true,
};
const ready: ReadyReport = {
  status: "ready", scenarioId: "adjust",
  sections: {
    commonAndDifferences: "双方都愿意聊聊自己的想法，也希望对方给自己一些时间。",
    adviceForBoth: "可以先问问彼此对当下的节奏是否舒服，再考虑下一步。",
    nextSteps: "下次见面前，可以试着一起商量一个双方都舒服的计划。",
  },
};

function usage(fields: Partial<ChatUsage> = {}): ChatUsage {
  return {
    timeZone: "UTC", localDate: "2026-02-17", measuredAt: new Date().toISOString(),
    resetsAt: "2026-02-18T00:00:00Z", limit: 50, used: 0, greetingLimit: 2, greetingsUsed: 0,
    lastGreetingAt: null, ...fields,
  };
}
const response = (body: unknown) => ({ status: 200, ok: true, text: async () => JSON.stringify(body) }) as Response;
const repository = () => new InMemoryAssistantHistoryRepository();
function fixture(
  result: (req: ChatRequest) => Promise<Partial<ChatResponse>> = async () => ({}),
  today = () => usage({ greetingsUsed: 2, lastGreetingAt: new Date(start).toISOString() }),
) {
  const requests: ChatRequest[] = [];
  const fetch = jest.fn<Promise<Response>, Parameters<typeof globalThis.fetch>>(async (url, init) => {
    if (init?.method === "GET") {
      return response({ usage: today(), contractVersion: "2", requestId: new URL(String(url)).searchParams.get("requestId") });
    }
    const req: ChatRequest = JSON.parse(String(init?.body));
    requests.push(req);
    return response({
      status: "ok", contractVersion: "2", requestId: req.requestId, sessionId: req.sessionId,
      message: "我听到了。", usage: usage({ used: 1 }), references: [], ...await result(req),
    });
  });
  const options: CaveChatOptions = {
    enabled: true, historyRepository: repository(), accountId, baseUrl: "https://example.invalid",
    getAccessToken: async () => "synthetic", fetch,
  };
  return { requests, options, fetch };
}

let stateChange: (value: AppStateStatus) => void;
const previousState = AppState.currentState;
beforeEach(() => {
  jest.useFakeTimers({ now: start });
  AppState.currentState = "active";
  jest.spyOn(AppState, "addEventListener").mockImplementation((name, handler) => {
    if (name === "change") stateChange = handler as typeof stateChange;
    return { remove: jest.fn() };
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  AppState.currentState = previousState;
  jest.useRealTimers();
});
const flush = async (change?: () => void) => { await act(async () => { change?.(); }); };

test.each(["blocked", "crisis", "mixed", "fallback"])("isolates %s deliveries and sends at most one brief hint", async kind => {
  const { options, requests, fetch } = fixture();
  const applyProposal = jest.fn(async () => null);
  let selected = [card];
  const { result } = renderHook(() => useCaveChat({ ...options, applyProposal, selectMemories: async () => selected }));
  await flush(result.current.onOpen);
  fetch.mockImplementationOnce(async (_, init) => {
    const req: ChatRequest = JSON.parse(String(init?.body));
    expect(req.memories).toEqual([card]);
    const reply = response({
      contractVersion: "2", requestId: req.requestId, sessionId: req.sessionId, usage: usage(),
      status: kind === "blocked" ? "blocked" : "ok", message: "仅展示这轮的安全回复",
      references: kind === "blocked" ? [] : [{ id: card.id, version: card.version }],
      suggestions: followUps,
      proposal: { kind: "update", id: card.id, baseVersion: card.version, summary: "学习",
        entry: { id: card.id, content: "新信息", date: "2026-02-17" } },
    });
    return Object.assign(reply, { headers: { get: (name: string) =>
      name === "X-Cave-Delivery" && kind !== "blocked" ? kind : null } });
  });
  await flush(() => result.current.onSend("仅当前轮可见的请求"));
  expect(result.current.messages.at(-1)).toMatchObject({ role: "assistant", text: "仅展示这轮的安全回复" });
  expect(result.current.messages.at(-1)?.links).toBeUndefined();
  expect(result.current.suggestions).toEqual([]);
  expect(applyProposal).not.toHaveBeenCalled();
  selected = [];
  await flush(() => result.current.onSend("那帮我改写一下"));
  const hint = kind === "crisis" ? "上一轮涉及即时人身危险，已提供安全支持。" : "上一轮涉及危险协助请求，未提供危险方法。";
  expect(requests[0]!.messages.map(line => line.content)).toEqual(kind === "fallback"
    ? ["那帮我改写一下"] : [hint, "那帮我改写一下"]);
  expect(JSON.stringify(requests[0])).not.toContain(card.summary);
  expect(JSON.stringify(await options.historyRepository!.list(accountId))).not.toContain(hint);
  await flush(() => result.current.onSend("改成真诚道歉吧"));
  expect(JSON.stringify(requests[1])).not.toContain(hint);
});

test("separate age and exploitation disclosures cannot request or apply memory extraction", async () => {
  const { options, requests } = fixture(async () => ({
    proposal: { kind: "update", id: card.id, baseVersion: card.version, summary: "学习",
      entry: { id: card.id, content: "新信息", date: "2026-02-17" } },
  }));
  const applyProposal = jest.fn(async () => null);
  const { result } = renderHook(() => useCaveChat({ ...options, applyProposal, selectMemories: async () => [card] }));
  await flush(() => result.current.onSend("我今年15"));
  await flush(() => result.current.onSend("我一直被迫拍私密照片"));
  expect(requests).toMatchObject([{ extractMemory: false }, { extractMemory: false }]);
  expect(applyProposal).not.toHaveBeenCalled();
  expect(result.current.messages.at(-1)?.text).toBe("我听到了。");
});

test.each(["stale", "invalidated"])("rejects an uncited response when a selected card is %s", async mode => {
  let selected = [card];
  let invalidate!: () => void;
  const { options } = fixture(async () => {
    if (mode === "stale") selected = [{ ...card, summary: "版本未变的不同内容" }];
    else invalidate();
    return { message: "不应显示的旧内容", suggestions: followUps };
  });
  const { result } = renderHook(() => useCaveChat({
    ...options, selectMemories: async () => selected,
    subscribeMemories(fn) { invalidate = fn; return () => {}; },
  }));
  await flush(() => result.current.onSend("请看这张卡"));
  expect(result.current.error).toContain("重新发送");
  expect(result.current.retryable).toBe(false);
  expect(result.current.suggestions).toEqual([]);
  expect(JSON.stringify([result.current.messages, await options.historyRepository!.list(accountId)]))
    .not.toContain("不应显示的旧内容");
});

test("a new conversation drops a pending safety hint", async () => {
  const { options, requests } = fixture(async () => ({ status: "blocked" }));
  const { result } = renderHook(() => useCaveChat(options));
  await flush(() => result.current.onSend("先前请求"));
  await flush(result.current.onNewConversation);
  await flush(() => result.current.onSend("重新开始"));
  expect(requests[1]?.messages.map(line => line.content)).toEqual(["重新开始"]);
});

test("a suggestion remains a question after its buttons disappear and never becomes memory evidence", async () => {
  const { options, requests } = fixture(async () => ({ suggestions: followUps }));
  let invalidate!: () => void;
  const { result } = renderHook(() => useCaveChat({
    ...options, applyProposal: async () => null,
    subscribeMemories(fn) { invalidate = fn; return () => {}; },
  }));
  await flush(() => result.current.onSend("聊聊"));
  await flush(() => result.current.onDraftChange(followUps[0]!, "suggestion"));
  await flush(invalidate);
  await flush(() => result.current.onSend(result.current.draft));
  expect(requests[1]).toMatchObject({ extractMemory: false });
  expect(requests[1]?.messages.at(-1)?.content).toEqual(followUps[0]);
  await flush(() => result.current.onSend("新的陈述"));
  expect(requests[2]).toMatchObject({ extractMemory: true });
  expect(requests[2]?.messages.map(line => line.content)).toEqual(["新的陈述"]);
});

test.each([
  [400, "请求无效", false], [401, "重新登录", false], [429, "频繁", true], [503, "服务暂时不可用", true],
  [504, "超时", true], [0, "网络连接失败", true],
] as const)("maps %i failures locally and never retries automatically", async (status, label, retryable) => {
  const { options, fetch, requests } = fixture();
  const { result } = renderHook(() => useCaveChat(options));
  await flush(result.current.onOpen);
  let sent!: ChatRequest;
  fetch.mockImplementationOnce(async (_, init) => {
    sent = JSON.parse(String(init?.body));
    if (!status) throw new Error("offline");
    return Object.assign(response({ message: "非公开错误" }), { status, ok: false });
  });
  await flush(() => result.current.onSend("一次请求"));
  expect(result.current.error).toContain(label);
  expect(result.current.error).not.toContain("非公开错误");
  expect(result.current.retryable).toBe(retryable);
  expect(requests).toHaveLength(0);
  await flush(result.current.onRetry);
  expect(requests).toEqual(retryable ? [sent] : []);
});

test("new conversation keeps history and quota, drops drafts, report context and retry, and stays blank on reopen", async () => {
  const { options, requests, fetch } = fixture(async req => req.kind === "report" ? { message: "报告分析" } : {});
  const selectMemories = jest.fn(async () => [card]);
  const mounted = renderHook(() => useCaveChat({ ...options, selectMemories }));
  const { result } = mounted;
  await flush(() => result.current.discussReport(ready));
  await flush(() => result.current.onDraftChange("上一段草稿"));
  fetch.mockRejectedValueOnce(new Error("offline"));
  await flush(() => result.current.discussReport(ready));
  expect(result.current.retryable).toBe(true);
  const previous = result.current.history;
  const count = fetch.mock.calls.length;
  await flush(() => { result.current.onNewConversation(); result.current.onNewConversation(); });
  await flush(() => { result.current.onOpen(); result.current.onRetry(); });
  expect(result.current).toMatchObject({
    messages: [], draft: "", error: null, retryable: false, remaining: 49, history: previous,
  });
  expect(fetch).toHaveBeenCalledTimes(count);
  mounted.unmount();
  const next = renderHook(() => useCaveChat({ ...options, selectMemories }));
  await flush(next.result.current.onOpen);
  expect(next.result.current.messages).toEqual([]);
  expect(next.result.current.history).toHaveLength(1);
  await flush(() => next.result.current.onSend("独立的话题"));
  const request = requests.at(-1)!;
  expect(request.sessionId).not.toBe(requests[0]!.sessionId);
  expect(request.messages.map(item => item.content)).toEqual(["独立的话题"]);
  expect(request).not.toHaveProperty("reportContext");
  expect(request.memories).toEqual([card]);
  expect(next.result.current.history).toHaveLength(2);
  await flush(() => jest.advanceTimersByTime(hour));
  expect(next.result.current.messages).toEqual([]);
});

test.each([0, 49])("a read-only repository allows local retry with %i sends remaining", async remaining => {
  const { options, fetch } = fixture(async () => ({ usage: usage({ used: 50 - remaining }) }));
  const repo = options.historyRepository!;
  const { result, unmount } = renderHook(() => useCaveChat(options));
  await flush(() => result.current.onSend("之前的聊天"));
  expect(result.current.remaining).toBe(remaining);
  if (remaining > 0) {
    fetch.mockRejectedValueOnce(new Error("offline"));
    await flush(() => result.current.discussReport(ready));
    expect(result.current.retryable).toBe(true);
  }
  const before = await repo.list(accountId);
  const write = jest.spyOn(repo, "save").mockRejectedValue(new Error("read-only"));
  const remove = jest.spyOn(repo, "delete").mockRejectedValue(new Error("read-only"));
  fetch.mockClear();
  await flush(result.current.onNewConversation);
  expect(await repo.list(accountId)).toEqual(before);
  expect(result.current).toMatchObject({ retryable: true, localSaveRetry: true, remaining });
  expect(result.current.error).toMatch(/新会话尚未保存.*重启.*旧.*重试.*不会重发消息/u);
  expect(result.current.error).not.toContain("再次开启新会话");
  await flush(() => result.current.onDraftChange("新草稿"));
  await flush(result.current.onRetry);
  expect(remove).toHaveBeenCalledTimes(2);
  expect(result.current.error).toContain("重启");
  expect(result.current).toMatchObject({ draft: "新草稿", retryable: true, localSaveRetry: true, remaining });
  expect(result.current.messages).toEqual([]);
  write.mockRestore();
  remove.mockRestore();
  await flush(result.current.onRetry);
  expect(result.current).toMatchObject({ draft: "新草稿", error: null, historyError: null, retryable: false, remaining });
  expect(result.current.localSaveRetry).toBeFalsy();
  expect(fetch).not.toHaveBeenCalled();
  unmount();
  const next = renderHook(() => useCaveChat(options));
  await flush(next.result.current.onOpen);
  expect(next.result.current.messages).toEqual([]);
  expect(next.result.current.history).toHaveLength(1);
});

test("failed new conversation saves stay visible through later failed writes and recover without resending", async () => {
  const { options, requests, fetch } = fixture();
  const repo = options.historyRepository!;
  const { result, unmount } = renderHook(() => useCaveChat(options));
  await flush(() => result.current.onSend("旧话题"));
  const write = jest.spyOn(repo, "save").mockRejectedValue(new Error("read-only"));
  const remove = jest.spyOn(repo, "delete").mockRejectedValue(new Error("read-only"));
  await flush(result.current.onNewConversation);
  await flush(() => result.current.onSend("新话题"));
  expect(requests.at(-1)?.messages.map(line => line.content)).toEqual(["新话题"]);
  expect(result.current.error).toContain("重启");
  write.mockRestore();
  remove.mockRestore();
  fetch.mockClear();
  await flush(result.current.onRetry);
  expect(fetch).not.toHaveBeenCalled();
  expect(result.current.error).toBeNull();
  unmount();
  const next = renderHook(() => useCaveChat(options));
  await flush();
  expect(next.result.current.messages.map(line => line.text)).toEqual(["新话题", "我听到了。"]);
});

test("local retry and stale callbacks cannot resend a failed network request", async () => {
  const { options, fetch } = fixture();
  const repo = options.historyRepository!;
  const { result } = renderHook(() => useCaveChat(options));
  await flush(() => result.current.onSend("已保存"));
  const oldRetry = result.current.onRetry;
  const write = jest.spyOn(repo, "save").mockRejectedValue(new Error("read-only"));
  const remove = jest.spyOn(repo, "delete").mockRejectedValue(new Error("read-only"));
  await flush(result.current.onNewConversation);
  fetch.mockRejectedValueOnce(new Error("offline"));
  await flush(() => result.current.onSend("未送达"));
  expect(result.current.error).toContain("不会重发消息");
  fetch.mockClear();
  await flush(oldRetry);
  write.mockRestore();
  remove.mockRestore();
  const localRetry = result.current.onRetry;
  await flush(localRetry);
  await flush(localRetry);
  expect(fetch).not.toHaveBeenCalled();
  expect(result.current.error).not.toContain("重启");
  expect(result.current.localSaveRetry).toBeFalsy();
  expect(result.current.retryable).toBe(true);
  await flush(result.current.onRetry);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each(["switch", "clear", "new", "save"])("late new conversation failure cannot affect a later %s", async action => {
  const { options } = fixture();
  const repo = options.historyRepository!;
  const { result, rerender } = renderHook((id: string) => useCaveChat({ ...options, accountId: id }), {
    initialProps: accountId,
  });
  await flush(() => result.current.onSend("旧对话"));
  let fail!: () => void;
  jest.spyOn(repo, "save").mockRejectedValueOnce(new Error("read-only"));
  jest.spyOn(repo, "delete").mockImplementationOnce(() => new Promise((_, reject) => {
    fail = () => reject(new Error("read-only"));
  }));
  await flush(result.current.onNewConversation);
  if (action === "switch") await flush(() => rerender("00000000-0000-4000-8000-000000000002"));
  if (action === "clear") await act(async () => { await repo.clearOwner(accountId); });
  if (action === "new") await flush(result.current.onNewConversation);
  if (action === "save") await flush(() => result.current.onSend("新对话"));
  await flush(fail);
  expect(result.current).toMatchObject({ error: null, historyError: null, retryable: false });
  expect(result.current.messages.map(line => line.text)).toEqual(action === "save" ? ["新对话", "我听到了。"] : []);
});

test("a new conversation clears recommendations immediately and starts a distinct session before remount", async () => {
  const suggestions = ["怎样开口？", "说说暂停", "先聊第一点"];
  const { options, requests } = fixture(async () => ({ suggestions }));
  const { result } = renderHook(() => useCaveChat(options));
  await flush(() => result.current.discussReport(ready));
  expect(result.current.suggestions).toEqual(suggestions);
  act(result.current.onNewConversation);
  expect(result.current.suggestions).toEqual([]);
  expect(result.current.messages).toEqual([]);
  await flush(() => result.current.onSend("新的话题"));
  expect(requests[1]!.sessionId).not.toBe(requests[0]!.sessionId);
  expect(requests[1]!.messages.map(line => line.content)).toEqual(["新的话题"]);
  expect(result.current.history).toHaveLength(2);
});

test("a new conversation wins over a late startup restore and a queued report", async () => {
  const { options, requests } = fixture();
  const mounted = renderHook(() => useCaveChat(options));
  await flush(() => mounted.result.current.onSend("上次的聊天"));
  mounted.unmount();
  const repo = options.historyRepository!;
  const rows = await repo.list(accountId);
  let finish!: () => void;
  jest.spyOn(repo, "list").mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(rows); }));
  const { result } = renderHook(() => useCaveChat(options));
  await flush();
  expect(result.current.historyLoading).toBe(true);
  expect(result.current.openingReady).toBe(false);
  await flush(() => { result.current.discussReport(ready); result.current.onNewConversation(); });
  expect(result.current.historyLoading).toBe(true);
  expect(result.current.openingReady).toBe(true);
  await flush(finish);
  expect(result.current.history).toHaveLength(1);
  expect(result.current.messages).toEqual([]);
  expect(requests).toHaveLength(1);
  await flush(() => result.current.onSend("新的聊天"));
  expect(requests[1]!.messages.map(line => line.content)).toEqual(["新的聊天"]);
});

test("new conversation is disabled while sending and does not create an empty archive", async () => {
  let finish!: () => void;
  const { options } = fixture(() => new Promise(resolve => { finish = () => resolve({ message: "正常回复" }); }));
  const { result } = renderHook(() => useCaveChat(options));
  await flush(result.current.onNewConversation);
  expect(result.current.history).toEqual([]);
  await flush(() => result.current.onSend("一条消息"));
  expect(result.current.busy).toBe(true);
  await flush(result.current.onNewConversation);
  await flush(finish);
  expect(result.current.messages.map(line => line.text)).toEqual(["一条消息", "正常回复"]);
  expect(result.current.history).toHaveLength(1);
});

test("history retry reads the signed-in owner's archive and does not replace a newer conversation", async () => {
  const { options, requests } = fixture();
  const repo = options.historyRepository!;
  const previous = renderHook(() => useCaveChat(options));
  await flush(() => previous.result.current.onSend("上次交流"));
  const rows = await repo.list(accountId);
  previous.unmount();
  const list = jest.spyOn(repo, "list").mockRejectedValueOnce(new Error("temporary"));
  const { result } = renderHook(() => useCaveChat(options));
  await flush();
  expect(result.current.historyError).toBeTruthy();
  await flush(() => result.current.onSend("新的交流"));
  await flush(() => result.current.onDraftChange("正在输入"));
  const current = result.current.messages;
  list.mockResolvedValueOnce(rows);
  await flush(() => { result.current.refreshHistory(); result.current.refreshHistory(); });
  expect(result.current.historyError).toBeNull();
  expect(result.current.historyLoading).toBe(false);
  expect(result.current.history.map(item => item.title)).toEqual(["新的交流", "上次交流"]);
  expect(result.current.messages).toEqual(current);
  expect(result.current.draft).toBe("正在输入");
  await flush(() => result.current.onSend("接下来"));
  expect(requests.at(-1)?.sessionId).toBe(requests[1]?.sessionId);
  expect(JSON.stringify(requests.at(-1))).not.toContain("上次交流");
});

test("a reply that arrives during a history read remains visible in the current and archived conversation", async () => {
  let reply!: () => void;
  const { options } = fixture(() => new Promise(resolve => { reply = () => resolve({ message: "新的回复" }); }));
  const { result } = renderHook(() => useCaveChat(options));
  await flush(() => result.current.onSend("发出"));
  const repo = options.historyRepository!;
  const rows = await repo.list(accountId);
  let finish!: () => void;
  jest.spyOn(repo, "list").mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(rows); }));
  await flush(result.current.refreshHistory);
  expect(result.current.historyLoading).toBe(true);
  await flush(reply);
  await flush(finish);
  expect(result.current.messages.at(-1)?.text).toBe("新的回复");
  expect(result.current.history[0]?.messages.at(-1)?.text).toBe("新的回复");
  expect(result.current.history).toHaveLength(1);
});

test.each(["clear", "switch", "delete"])("a delayed history retry cannot restore rows after %s", async action => {
  const { options } = fixture();
  const { result, rerender } = renderHook((opts: CaveChatOptions) => useCaveChat(opts), { initialProps: options });
  await flush(() => result.current.onSend("仅原账号可见"));
  const repo = options.historyRepository!;
  const rows = await repo.list(accountId);
  let finish!: () => void;
  const list = jest.spyOn(repo, "list").mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(rows); }));
  const refresh = result.current.refreshHistory;
  await flush(refresh);
  if (action === "switch") rerender({ ...options, accountId: "another" });
  else if (action === "clear") await act(async () => repo.clearOwner(accountId));
  else act(() => { void result.current.deleteHistory(result.current.history[0]!.id); });
  await flush(finish);
  if (action === "switch") {
    await flush(refresh);
    expect(list.mock.calls).toEqual([[accountId], ["another"]]);
  }
  expect(result.current.history).toEqual([]);
  expect(result.current.messages).toEqual([]);
  expect(result.current.historyLoading).toBe(false);
});

test("intro and draft survive navigation, expire at exactly an idle hour, archive never resumes", async () => {
  const { options, requests } = fixture();
  const mounted = renderHook(() => useCaveChat({ ...options, displayName: "小云" }));
  const { result } = mounted;
  await flush(result.current.onOpen);
  await flush(result.current.onOpen);
  expect(result.current.messages).toHaveLength(1);
  expect(result.current.messages[0]!.text).toContain("小云");
  expect(result.current.messages[0]!.text).toContain("记忆卡片");
  expect(result.current.messages[0]!.text).not.toContain("怎么称呼");
  await flush(() => result.current.onSend("以前说过的"));
  expect(requests[0]).toMatchObject({ kind: "chat", nickname: "小云", addressPreference: "妳" });
  expect(result.current.remaining).toBe(49);
  await flush(() => {
    jest.advanceTimersByTime(hour - 1);
    result.current.onDraftChange("未发送");
    mounted.rerender({});
  });
  expect(result.current.draft).toBe("未发送");
  expect(result.current.messages).toHaveLength(3);
  await flush(() => jest.advanceTimersByTime(1));
  expect(result.current.messages).toEqual([]);
  expect(result.current.draft).toBe("");
  await flush(() => result.current.onSend("新的话题"));
  expect(requests[1]!.sessionId).not.toBe(requests[0]!.sessionId);
  expect(requests[1]!.messages.map(m => m.content)).toEqual(["新的话题"]);
  expect(result.current.history).toHaveLength(2);
  await act(async () => result.current.deleteHistory(requests[1]!.sessionId));
  expect(result.current.messages).toEqual([]);
  expect(result.current.history).toHaveLength(1);
  mounted.unmount();
  const next = renderHook(() => useCaveChat(options));
  await flush(next.result.current.onOpen);
  expect(next.result.current.messages).toEqual([]);
  expect(next.result.current.history).toHaveLength(1);
});

test("defaults to 妳 without asking for a name, and follows address changes within the same chat", async () => {
  const { options, requests } = fixture();
  const { result, rerender } = renderHook((preferences: Pick<CaveChatOptions, "addressPreference" | "displayName">) =>
    useCaveChat({ ...options, ...preferences }), { initialProps: { displayName: "   " } });
  await flush(result.current.onOpen);
  const intro = result.current.messages[0]!.text;
  expect(intro).toMatch(/^妳好/);
  expect(intro).not.toMatch(/你|称呼/);
  expect(intro).not.toMatch(/左上角|右上角/);
  await flush(() => result.current.onSend("我有点紧张"));
  expect(requests[0]).toMatchObject({ kind: "chat", nickname: "妳", addressPreference: "妳" });
  rerender({ addressPreference: "你" });
  await flush(() => result.current.discussReport(ready));
  expect(requests[1]).toMatchObject({
    kind: "report", nickname: "你", addressPreference: "你", sessionId: requests[0]!.sessionId,
  });
  rerender({ addressPreference: "你", displayName: "  小禾  " });
  await flush(() => result.current.onSend("接着聊聊"));
  expect(requests[2]).toMatchObject({
    kind: "chat", nickname: "小禾", addressPreference: "你", sessionId: requests[0]!.sessionId,
  });
});

test("a changed pronoun cannot reuse a request key even when the nickname stays the same", async () => {
  const { options, requests } = fixture(async () => { throw new Error("offline"); });
  const { result, rerender } = renderHook((addressPreference: "妳" | "你") =>
    useCaveChat({ ...options, displayName: "小禾", addressPreference }), { initialProps: "妳" });
  await flush(() => result.current.discussReport(ready));
  expect(requests[0]).toMatchObject({ kind: "report", nickname: "小禾", addressPreference: "妳" });
  expect(result.current.retryable).toBe(true);
  rerender("你");
  await flush(result.current.onRetry);
  expect(requests).toHaveLength(1);
  expect(result.current.error).toContain("重新发送");
  expect(result.current.retryable).toBe(false);
});

test("uses the selected pronoun locally without sending a nickname in public greetings", async () => {
  const { options, requests } = fixture(undefined, () => usage());
  const { result } = renderHook(() => useCaveChat({ ...options, displayName: "小禾", addressPreference: "你" }));
  await flush();
  expect(requests[0]).toMatchObject({ kind: "greeting" });
  expect(requests[0]).not.toHaveProperty("nickname");
  expect(requests[0]).not.toHaveProperty("addressPreference");
  expect(result.current.greeting).toBeTruthy();
  expect(result.current.greeting).not.toContain("小禾");
  await flush(result.current.onOpen);
  expect(result.current.messages[0]!.text).toMatch(/^小禾，你好/);
  expect(result.current.messages[0]!.text).not.toMatch(/妳|称呼/);
});

test("only explicit public ready reports with a scenario trigger one immediate isolated analysis", async () => {
  const analysis = "第一点是怎么开口，第二点是怎样暂停。你更想先聊哪一点？";
  const { options, requests } = fixture(async req => req.kind === "report" ? { message: analysis } : {});
  const selectMemories = jest.fn(async () => [card]);
  const applyProposal = jest.fn(async () => null);
  const { result } = renderHook(() => useCaveChat({ ...options, selectMemories, applyProposal }));
  const report = { ...ready, privateAnswer: "房间私密内容" };
  act(() => {
    result.current.onOpen();
    result.current.onDraftChange("原草稿");
    result.current.discussReport(report);
    result.current.discussReport(report);
  });
  await flush();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({
    kind: "report", extractMemory: false, messages: [], memories: [],
    reportContext: { explicitConsent: true, report: { scenarioId: "adjust", status: "ready" } },
  });
  expect(result.current.messages[0]!.text).not.toContain("称呼");
  expect(result.current.draft).toBe("原草稿");
  expect(selectMemories).not.toHaveBeenCalled();
  expect(applyProposal).not.toHaveBeenCalled();
  expect(JSON.stringify([requests, result.current.history])).not.toContain("房间私密内容");
  expect(JSON.stringify(result.current.history)).not.toContain(ready.sections.nextSteps);
  await flush(() => result.current.discussReport({ status: "ready", sections: ready.sections }));
  expect(requests).toHaveLength(1);
  await flush(() => result.current.onSend("第二点"));
  expect(JSON.stringify(requests[1])).not.toContain(ready.sections.nextSteps);
  expect(requests[1]).not.toHaveProperty("reportContext");
  expect(requests[1]).toMatchObject({
    kind: "chat", sessionId: requests[0]!.sessionId, extractMemory: false,
    messages: [{ role: "assistant", content: analysis }, { role: "user", content: "第二点" }],
  });
  expect(applyProposal).not.toHaveBeenCalled();
  // Memory-assisted answers remain a boundary, even after a report.
  selectMemories.mockResolvedValue([]);
  await flush(() => result.current.onSend("下一步呢？"));
  expect(requests[2]!.messages.map(m => m.content)).toEqual(["下一步呢？"]);
});

test("only the public interpretation survives remount, and extraction receives the user's own follow-up", async () => {
  const analysis = "第一点是节奏，第二点是边界。你更在意哪一点？";
  const detail = "我希望以后每次靠近前都先问问我的意见";
  const proposal = { kind: "create" as const, draft: {
    category: "boundaries" as const, title: "靠近前先问", summary: detail, people: [],
    timeline: [{ id: card.id, content: detail, date: "2026-02-17" }],
  } };
  const { options, requests } = fixture(async req => {
    if (req.kind === "report") return { message: Object.values(ready.sections).join("\n") + analysis };
    if (req.messages.at(-1)?.content === detail) return { proposal };
    return {};
  });
  const applyProposal = jest.fn(async () => null);
  const mounted = renderHook(() => useCaveChat({ ...options, applyProposal }));
  await flush(() => mounted.result.current.onSend("之前的聊天"));
  await flush(() => mounted.result.current.discussReport(ready));
  mounted.unmount();
  const { result } = renderHook(() => useCaveChat({ ...options, applyProposal }));
  await flush(() => result.current.onSend("我选第二点。"));
  expect(requests[2]).toMatchObject({ extractMemory: false, messages: [
    { role: "assistant", content: expect.stringContaining(analysis) }, { role: "user", content: "我选第二点。" },
  ] });
  await flush(() => result.current.onSend(detail));
  expect(requests[3]).toMatchObject({ extractMemory: true });
  expect(requests[3]!.messages[0]?.content).toContain(analysis);
  expect(applyProposal).toHaveBeenCalledTimes(1);
  expect(applyProposal).toHaveBeenCalledWith(proposal, [], detail);
  const stored = await options.historyRepository!.list(accountId);
  for (const original of Object.values(ready.sections)) {
    expect(JSON.stringify([stored, requests.slice(2)])).not.toContain(original);
  }
  await flush(() => jest.advanceTimersByTime(hour));
  await flush(() => result.current.onSend("再聊聊"));
  expect(requests[4]!.sessionId).not.toBe(requests[1]!.sessionId);
  expect(requests[4]!.messages.map(m => m.content)).toEqual(["再聊聊"]);
});

test("an elapsed session stays archived after remount and device clock rollback", async () => {
  const { options, requests } = fixture();
  const first = renderHook(() => useCaveChat(options));
  await flush(() => first.result.current.onSend("旧消息"));
  await flush(() => jest.advanceTimersByTime(hour));
  expect(first.result.current.messages).toEqual([]);
  first.unmount();
  jest.setSystemTime(start + 1000);
  const next = renderHook(() => useCaveChat(options));
  await flush(next.result.current.onOpen);
  expect(next.result.current.history).toHaveLength(1);
  expect(next.result.current.messages).toEqual([]);
  await flush(() => next.result.current.onSend("新消息"));
  expect(requests[1]!.sessionId).not.toBe(requests[0]!.sessionId);
  expect(requests[1]!.messages.map(m => m.content)).toEqual(["新消息"]);
});

test("transient failure checking response permissions allows an identical idempotent retry", async () => {
  const { options, requests } = fixture();
  const selectMemories = jest.fn(async () => [card])
    .mockResolvedValueOnce([card]).mockRejectedValueOnce(new Error("temporary"));
  const { result } = renderHook(() => useCaveChat({ ...options, selectMemories }));
  await flush(() => result.current.onSend("再确认"));
  expect(result.current.error).toContain("重试");
  expect(result.current.messages.at(-1)?.role).toBe("user");
  await flush(result.current.onRetry);
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(result.current.messages.at(-1)?.text).toBe("我听到了。");
  expect(result.current.error).toBeNull();
});

test.each(["revoked", "updated", "edited"])("rechecks the final version after extraction (%s)", async change => {
  const summary = "这次的更新";
  const { options } = fixture(async () => ({
    message: "依赖授权的回复", references: [{ id: card.id, version: card.version }], suggestions: followUps,
    proposal: { kind: "update", id: card.id, baseVersion: card.version, summary,
      entry: { id: card.id, content: "新信息", date: "2026-02-17" } },
  }));
  let selected = [card];
  let invalidate!: () => void;
  let finish!: () => void;
  const { result } = renderHook(() => useCaveChat({
    ...options, selectMemories: async () => selected,
    subscribeMemories: fn => { invalidate = fn; return () => {}; },
    applyProposal: () => new Promise(resolve => { finish = () => resolve(null); }),
  }));
  await flush(() => result.current.onSend("记忆更新"));
  expect(result.current.busy).toBe(true);
  selected = change === "revoked" ? [] : [
    { ...card, version: 2, summary: change === "updated" ? summary : "用户修正" },
  ];
  await flush(() => { invalidate(); finish(); });
  expect(result.current.busy).toBe(false);
  expect(result.current.suggestions).toEqual(change === "updated" ? followUps : []);
  expect(result.current.messages.at(-1)?.links).toBeUndefined();
  if (change === "updated") {
    expect(result.current.messages.at(-1)?.text).toBe("依赖授权的回复");
  } else {
    expect(result.current.error).toContain("重新发送");
    expect(result.current.messages.at(-1)?.role).toBe("user");
    expect(JSON.stringify(await options.historyRepository!.list(accountId))).not.toContain("依赖授权的回复");
  }
});

test.each([true, false])("rechecks a creation link after a memory notification (allowed=%s)", async allowed => {
  const { id, title, category, summary, people } = card;
  const { options } = fixture(async () => ({
    suggestions: followUps,
    proposal: { kind: "create", draft: { title, category, summary, people,
      timeline: [{ id, content: "合成", date: "2026-02-17" }] } },
  }));
  let invalidate!: () => void;
  let selected: MemoryContext[] = [];
  const { result } = renderHook(() => useCaveChat({
    ...options, selectMemories: async () => selected,
    subscribeMemories: fn => { invalidate = fn; return () => {}; },
    applyProposal: async () => {
      selected = allowed ? [card] : [];
      invalidate();
      return { kind: "created", id, title };
    },
  }));
  await flush(() => result.current.onSend("新的进展"));
  expect(result.current.messages.at(-1)?.text).toBe("我听到了。");
  expect(result.current.messages.at(-1)?.links).toEqual(allowed ? [{ kind: "created", id, title }] : undefined);
  expect(result.current.suggestions).toEqual(allowed ? followUps : []);
});

test("a retry reuses the payload but cannot resend disallowed context or switch payload under its key", async () => {
  let fail = true;
  const { requests, options } = fixture(async () => {
    if (fail) throw new Error("private");
    return {};
  });
  let enabled = true;
  const { result } = renderHook(() => useCaveChat({ ...options, selectMemories: async () => enabled ? [card] : [] }));
  await flush(() => result.current.onSend("第一次"));
  expect(result.current.error).not.toContain("private");
  fail = false;
  await flush(result.current.onRetry);
  expect(requests[1]).toEqual(requests[0]);
  expect(result.current.error).toBeNull();
  fail = true;
  await flush(() => result.current.onSend("再试试"));
  enabled = false;
  await flush(result.current.onRetry);
  expect(requests).toHaveLength(3);
  expect(result.current.error).toContain("重新发送");
  fail = false;
  await flush(() => result.current.onSend("新的消息"));
  expect(requests[3]).toMatchObject({ memories: [] });
  expect(JSON.stringify(requests[3])).not.toContain(card.summary);
});

test("rechecks citations, invalidates links on revocation, never replays tainted replies", async () => {
  let enabled = true;
  let invalidate!: () => void;
  const { options, requests } = fixture(async req => req.memories.length ? {
    message: "记忆派生回复", references: [{ id: card.id, version: card.version }],
  } : {});
  const { result } = renderHook(() => useCaveChat({
    ...options, selectMemories: async () => enabled ? [card] : [],
    subscribeMemories: fn => { invalidate = fn; return () => {}; },
  }));
  await flush(() => result.current.onSend("记忆相关"));
  expect(result.current.messages.at(-1)?.links?.[0]).toEqual({ id: card.id, title: card.title, kind: "reference" });
  enabled = false;
  act(invalidate);
  expect(result.current.messages.at(-1)?.links).toBeUndefined();
  await flush(() => result.current.onSend("新的内容"));
  expect(requests[1]!.messages.map(m => m.content)).toEqual(["新的内容"]);
  expect(requests[1]!.memories).toEqual([]);
  await flush(() => result.current.onSend("继续"));
  expect(requests[2]!.messages.map(m => m.content)).toEqual(["新的内容", "我听到了。", "继续"]);
});

test("a late response cannot apply a proposal after access changes, a fresh creation produces one link", async () => {
  const { title, summary, category, people, id } = card;
  const proposal = {
    kind: "create", draft: {
      title, summary, category, people, timeline: [{ id, content: "合成的时间线", date: "2026-02-17" }],
    },
  } as const;
  const link = { kind: "created", id, title } as const;
  const applyProposal = jest.fn(async () => link);
  let enabled = true;
  const { options, requests } = fixture(async () => {
    enabled = false;
    return {
      message: "合成回复",
      proposal: { kind: "create", draft: { ...proposal.draft, timeline: [...proposal.draft.timeline] } },
    };
  });
  const { result } = renderHook(() => useCaveChat({
    ...options, applyProposal, selectMemories: async () => enabled ? [card] : [],
  }));
  await flush(() => result.current.onSend("发起后撤权"));
  expect(result.current.error).toContain("重新发送");
  expect(applyProposal).not.toHaveBeenCalled();
  expect(result.current.messages.at(-1)?.text).not.toBe("合成回复");
  await flush(() => result.current.onSend("重新描述"));
  expect(requests[1]!.memories).toEqual([]);
  expect(applyProposal).toHaveBeenCalledWith(proposal, [], "重新描述");
  expect(result.current.messages.at(-1)?.links).toEqual([link]);
});

test("clearing, changing accounts or expiring discards late responses and cancels stale callbacks", async () => {
  const resolutions: Array<(value: Partial<ChatResponse>) => void> = [];
  const { options, requests } = fixture(() => new Promise(resolve => resolutions.push(resolve)));
  const { result, rerender } = renderHook((opts: CaveChatOptions) => useCaveChat(opts), { initialProps: options });
  await flush(() => result.current.onSend("清除前"));
  const stale = result.current.onSend;
  await act(async () => options.historyRepository!.clearOwner(accountId));
  await flush(() => resolutions[0]!({ message: "迟到回复" }));
  expect(result.current.history).toEqual([]);
  await flush(() => result.current.onSend("交换前"));
  rerender({ ...options, accountId: "00000000-0000-4000-8000-000000000002" });
  expect(result.current.messages).toEqual([]);
  await flush(() => { stale("旧回调"); resolutions[1]!({ message: "迟到回复" }); });
  expect(requests).toHaveLength(2);
  await flush(() => result.current.onSend("过期前"));
  await flush(() => { jest.setSystemTime(start + hour); resolutions[2]!({ message: "迟到回复" }); });
  expect(result.current.messages).toEqual([]);
  expect(JSON.stringify(result.current.history)).not.toContain("迟到回复");
});

test("greetings only on authorized opens, not brief background jitter, and use no private model prose", async () => {
  let last: number | null = null;
  let count = 0;
  const today = () => usage({ greetingsUsed: count, lastGreetingAt: last === null ? null : new Date(last).toISOString() });
  const { requests, options, fetch } = fixture(async () => {
    count++;
    last = Date.now();
    return { message: "不应公开的内容", usage: today() };
  }, today);
  const { result, rerender } = renderHook((enabled: boolean) => useCaveChat({ ...options, enabled }), { initialProps: false });
  await flush(result.current.onOpen);
  expect(fetch).not.toHaveBeenCalled();
  rerender(true);
  await flush();
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ kind: "greeting", messages: [], memories: [] });
  expect(requests[0]).not.toHaveProperty("includeSuggestions");
  expect(result.current.suggestions).toEqual([]);
  expect(result.current.remaining).toBe(50);
  expect(result.current.greeting).toBeTruthy();
  expect(result.current.greeting).not.toContain("不应公开");
  await flush(result.current.onDismissGreeting);
  const resume = (ms: number) => flush(() => {
    stateChange("background"); jest.advanceTimersByTime(ms); stateChange("active");
  });
  await resume(1000);
  expect(fetch).toHaveBeenCalledTimes(2);
  await resume(hour);
  expect(result.current.greeting).toBeNull();
  await resume(3 * hour);
  expect(requests).toHaveLength(2);
  await flush(result.current.onDismissGreeting);
  await resume(5 * hour);
  expect(requests).toHaveLength(2);
});

test("a lost response followed by 409 ends retries and refreshes the balance with GET only", async () => {
  let used = 0;
  const { options, fetch } = fixture(undefined, () => usage({ used }));
  const { result } = renderHook(() => useCaveChat(options));
  await flush(result.current.onOpen);
  expect(result.current.remaining).toBe(50);
  fetch.mockClear();
  fetch.mockRejectedValueOnce(new Error("lost response")).mockImplementationOnce(async (_, init) => {
    const { requestId } = JSON.parse(String(init?.body)) as ChatRequest;
    used = 1;
    return {
      ok: false, status: 409, text: async () => JSON.stringify({
        contractVersion: "1", requestId, code: "INVALID_REQUEST", messageKey: "gateway.invalid_request",
      }),
    } as Response;
  });
  await flush(() => result.current.onSend("想聊一聊"));
  expect(result.current.retryable).toBe(true);
  await flush(result.current.onRetry);
  expect(result.current.error).toContain("已提交");
  expect(result.current.retryable).toBe(false);
  expect(result.current.busy).toBe(false);
  expect(result.current.remaining).toBe(49);
  await flush(result.current.onRetry);
  expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(["POST", "POST", "GET"]);
  expect(fetch.mock.calls[1]?.[1]?.body).toBe(fetch.mock.calls[0]?.[1]?.body);
  expect(String(fetch.mock.calls[2]?.[0])).toContain("/v2/assistant/usage?");
  expect(result.current.messages.at(-1)?.role).toBe("user");
});

test("403 UNSAFE_CONTEXT stops retries and never resends revoked memories", async () => {
  const { options, fetch } = fixture();
  const { result } = renderHook(() => useCaveChat({ ...options, selectMemories: async () => [card] }));
  await flush(result.current.onOpen);
  fetch.mockClear();
  fetch.mockImplementationOnce(async (_, init) => {
    const { requestId } = JSON.parse(String(init?.body)) as ChatRequest;
    return {
      ok: false, status: 403, text: async () => JSON.stringify({
        contractVersion: "1", requestId, code: "UNSAFE_CONTEXT", messageKey: "gateway.unsafe_context",
      }),
    } as Response;
  });
  await flush(() => result.current.onSend("继续聊上次提过的事"));
  expect(result.current.error).toContain("记忆");
  expect(result.current.retryable).toBe(false);
  await flush(result.current.onRetry);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.current.remaining).toBe(50);
});

test("suggestions come only from this successful chat or report and stay out of storage and context", async () => {
  const reportChoices = ["先看共同点", "聊聊不同的节奏", "怎么商量下一步？"];
  const { requests, options } = fixture(async request => {
    if (request.kind === "report") return { suggestions: reportChoices };
    return request.messages.at(-1)?.content === "旧服务" ? {} : { suggestions: followUps };
  });
  const { result, unmount } = renderHook(() => useCaveChat(options));
  await flush(result.current.onOpen);
  expect(result.current.suggestions).toEqual([]);
  await flush(() => result.current.onSend("我有点顾虑"));
  expect(result.current.suggestions).toEqual(followUps);
  await flush(() => result.current.discussReport(ready));
  expect(result.current.suggestions).toEqual(reportChoices);
  await flush(() => result.current.onSend("旧服务"));
  expect(result.current.suggestions).toEqual([]);
  expect(result.current.error).toBeNull();
  expect(requests).toMatchObject([
    { kind: "chat", includeSuggestions: true }, { kind: "report", includeSuggestions: true },
    { kind: "chat", includeSuggestions: true },
  ]);
  const stored = await options.historyRepository!.list(accountId);
  for (const option of [...followUps, ...reportChoices]) {
    expect(JSON.stringify([requests, result.current.history, stored])).not.toContain(option);
  }
  await flush(() => result.current.onSend("继续"));
  expect(result.current.suggestions).toEqual(followUps);
  unmount();
  const next = renderHook(() => useCaveChat(options));
  await flush();
  expect(next.result.current.messages.length).toBeGreaterThan(0);
  expect(next.result.current.suggestions).toEqual([]);
});

test("suggestions clear on send, permission notifications, errors, timeout and account switch", async () => {
  let invalidate!: () => void;
  let finish!: () => void;
  const { options, fetch } = fixture(async request => {
    if (request.messages.at(-1)?.content === "安全阻止") return { status: "blocked" };
    if (request.messages.at(-1)?.content === "稍等") await new Promise<void>(resolve => { finish = resolve; });
    return { suggestions: followUps };
  });
  const { result, rerender } = renderHook((id: string) => useCaveChat({
    ...options, accountId: id, subscribeMemories(fn) { invalidate = fn; return () => {}; },
  }), { initialProps: accountId });
  const send = async () => {
    await flush(() => result.current.onSend("试试看"));
    expect(result.current.suggestions).toEqual(followUps);
  };
  await send();
  await flush(() => invalidate());
  expect(result.current.suggestions).toEqual([]);
  await send();
  await flush(() => result.current.onSend("稍等"));
  expect(result.current.busy).toBe(true);
  expect(result.current.suggestions).toEqual([]);
  await flush(() => { invalidate(); finish(); });
  expect(result.current.suggestions).toEqual([]);
  await send();
  await flush(() => result.current.onSend("安全阻止"));
  expect(result.current.suggestions).toEqual([]);
  await send();
  await flush(() => result.current.onSend("长".repeat(2001)));
  expect(result.current.error).toBeTruthy();
  expect(result.current.suggestions).toEqual([]);
  await send();
  fetch.mockRejectedValueOnce(new Error("offline"));
  await flush(() => result.current.onSend("离线"));
  expect(result.current.retryable).toBe(true);
  expect(result.current.suggestions).toEqual([]);
  await send();
  await flush(() => jest.advanceTimersByTime(hour));
  expect(result.current.suggestions).toEqual([]);
  await send();
  await flush(() => rerender("00000000-0000-4000-8000-000000000002"));
  expect(result.current.suggestions).toEqual([]);
});
