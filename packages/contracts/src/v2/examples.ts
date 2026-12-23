import type { ChatHistory, ChatMessage, ChatRequest, ChatResponse } from "./chat";
import type { MemoryDraft, MemoryCard, MemorySyncRequest, MemorySyncResponse } from "./memory";
import type { ChatUsage, ChatUsageRequest, ChatUsageResponse } from "./usage";

// Synthetic fixtures only. Real callers generate a fresh requestId per action and reuse it on retry.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const envelope = (n: number) => ({ contractVersion: "2" as const, requestId: id(n) });
const ownerAccountId = id(1);
const sessionId = id(2);
const timeZone = "Asia/Shanghai";
const overview = {
  title: "和朋友约定安静时间",
  category: "boundaries" as const,
  people: ["朋友小雨"],
  summary: "我想和小雨说好，晚间散步时可以各自安静一会儿。",
};
const draft: MemoryDraft = {
  ...overview,
  timeline: [{ id: id(3), date: "2026-04-30", content: "准备向小雨说明自己需要安静时间。" }],
};
const syncRequest: MemorySyncRequest = {
  ...envelope(10), cursor: null,
  mutations: [{ kind: "create", id: id(4), draft, aiEnabled: true, baseVersion: 0 }],
};
const reference = { id: id(4), version: 1 };
const card: MemoryCard = {
  ...draft, ...reference, ownerAccountId, aiEnabled: true,
  createdAt: "2026-04-30T11:00:00Z", updatedAt: "2026-04-30T11:00:00Z",
};
const syncResponse: MemorySyncResponse = {
  ...envelope(10), ownerAccountId, cursor: "page-1", hasMore: false, changes: [card], conflicts: [],
};

const greetingRequest: ChatRequest = {
  ...envelope(11), kind: "greeting", consent: true, timeZone, sessionId, messages: [], memories: [],
};
const message: ChatMessage = {
  id: id(5), sessionId, createdAt: "2026-05-01T11:30:00Z", role: "user",
  content: "我和小雨今天约好了，散步前十分钟安静走。以后想改时间怎么说？",
};
const chatRequest: ChatRequest = {
  ...envelope(12), kind: "chat", consent: true, timeZone, sessionId, messages: [message],
  memories: [{ ...reference, ...overview, aiEnabled: true }], extractMemory: true,
};
const usage: ChatUsage = {
  timeZone, localDate: "2026-05-01", used: 1, limit: 50, greetingsUsed: 1, greetingLimit: 2,
  lastGreetingAt: "2026-05-01T11:29:30Z", measuredAt: "2026-05-01T11:30:02Z", resetsAt: "2026-05-01T16:00:00Z",
};
const usageRequest: ChatUsageRequest = { ...envelope(13), timeZone };
const usageResponse: ChatUsageResponse = { ...envelope(13), usage };
const summary = "我和小雨约定，散步开始的十分钟先安静走。";
const entry = { id: id(6), date: "2026-05-01", content: "小雨和我达成了先安静走十分钟的约定。" };
const chatResponse: ChatResponse = {
  ...envelope(12), sessionId, status: "ok", usage, references: [reference],
  message: "你可以说：“今天我想多安静走五分钟，你觉得呢？”",
  proposal: { kind: "update", id: card.id, baseVersion: card.version, summary, entry },
};
const history: ChatHistory = {
  ownerAccountId,
  sessions: [{
    id: sessionId, ownerAccountId, startedAt: message.createdAt, lastActivityAt: usage.measuredAt,
    messages: [
      message,
      { id: id(7), sessionId, role: "assistant", content: chatResponse.message, createdAt: usage.measuredAt },
    ],
  }],
};

// Another device revoked access before this device could sync the accepted update.
const conflictRequest: MemorySyncRequest = {
  ...envelope(14), cursor: syncResponse.cursor,
  mutations: [{
    kind: "update", id: card.id, baseVersion: card.version,
    draft: { ...draft, summary, timeline: [...draft.timeline, entry] },
  }],
};
const conflictResponse: MemorySyncResponse = {
  ...envelope(14), ownerAccountId, cursor: "page-2", hasMore: false, changes: [],
  conflicts: [{
    id: card.id, reason: "access-revoked",
    current: { ...card, aiEnabled: false, version: 2, updatedAt: "2026-05-01T11:30:03Z" },
  }],
};

// Separate explicit report action. No room answers and no extra user message.
const reportRequest: ChatRequest = {
  ...envelope(15), kind: "report", consent: true, timeZone, sessionId: id(8), messages: [], memories: [],
  reportContext: {
    explicitConsent: true,
    report: {
      status: "ready", version: "paired-report-v0.2", scenarioId: "first-overnight",
      sections: {
        commonAndDifferences: { text: "双方都愿意一起度过周末，对睡前需要的安静时间有不同期待。" },
        adviceForBoth: { text: "先谈好各自的作息习惯和休息空间，任何一方都可以随时调整计划。" },
        nextSteps: { text: "出发前一起确认休息安排，并约好想提前回家时怎样互相告知。" },
      },
    },
  },
};

export const caveV2Examples = {
  chatRequest, greetingRequest, reportRequest, chatResponse, usage, usageRequest, usageResponse, history,
  syncRequest, syncResponse, conflictRequest, conflictResponse,
};
