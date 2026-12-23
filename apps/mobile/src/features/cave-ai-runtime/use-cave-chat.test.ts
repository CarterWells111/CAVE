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
  expect(requests[0]).toMatchObject({ kind: "chat", nickname: "小云" });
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

test("only explicit public ready reports with a scenario trigger one immediate isolated analysis", async () => {
  const { options, requests } = fixture();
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
  expect(result.current.messages[0]!.text).toContain("怎么称呼");
  expect(result.current.draft).toBe("原草稿");
  expect(selectMemories).not.toHaveBeenCalled();
  expect(applyProposal).not.toHaveBeenCalled();
  expect(JSON.stringify([requests, result.current.history])).not.toContain("房间私密内容");
  expect(JSON.stringify(result.current.history)).not.toContain(ready.sections.nextSteps);
  await flush(() => result.current.discussReport({ status: "ready", sections: ready.sections }));
  expect(requests).toHaveLength(1);
  await flush(() => result.current.onSend("接着说"));
  expect(JSON.stringify(requests[1])).not.toContain(ready.sections.nextSteps);
  expect(requests[1]!.messages).toHaveLength(1);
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
    message: "依赖授权的回复", references: [{ id: card.id, version: card.version }],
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
