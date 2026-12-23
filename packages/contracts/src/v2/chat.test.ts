import { describe, expect, it } from "vitest";
import {
  ChatExchangeSchema, ChatHistorySchema, ChatRequestSchema, ChatResponseSchema, ChatSessionSchema,
  type ChatMessage, type ChatRequest, type ChatResponse, type ChatSession, type ReportContext,
} from "./chat";
import { caveV2Examples as samples } from "./examples";
import type { MemoryContext, MemoryProposal } from "./memory";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sessionId = id(1);
const ownerAccountId = id(2);
const createdAt = "2026-05-01T11:00:00Z";
const message: ChatMessage = { id: id(3), sessionId, role: "user", content: "想聊聊最近的感受", createdAt };
const session: ChatSession = {
  id: sessionId, ownerAccountId, startedAt: createdAt, lastActivityAt: createdAt, messages: [message],
};
const memory: MemoryContext = {
  id: id(4), version: 2, aiEnabled: true, title: "入学", category: "growth", summary: "正在适应新环境", people: [],
};
const proposal: MemoryProposal = {
  kind: "update", id: memory.id, baseVersion: memory.version, summary: "逐渐适应新环境",
  entry: { id: id(5), date: "2026-05-01", content: "开始参加社团" },
};
const base = { contractVersion: "2", requestId: id(6), sessionId } as const;
const request: ChatRequest = {
  ...base, consent: true, kind: "chat", timeZone: "UTC", messages: [message], memories: [memory],
  firstChat: true, nickname: "小晴", extractMemory: true,
};
const response: ChatResponse = {
  ...base, status: "ok", message: "最近发生了什么？", references: [{ id: memory.id, version: memory.version }],
  usage: {
    timeZone: "UTC", localDate: "2026-05-01", used: 1, limit: 50, greetingsUsed: 0, greetingLimit: 2,
    lastGreetingAt: null, resetsAt: "2026-05-02T00:00:00Z", measuredAt: "2026-05-01T11:00:01Z",
  },
};

describe("local history and current session", () => {
  it("keeps full local history isolated by owner and session", () => {
    const messages = Array.from({ length: 25 }, (_, index) => ({ ...message, id: id(index + 10) }));
    const history = { ownerAccountId, sessions: [{ ...session, messages }] };
    expect(ChatHistorySchema.parse(history)).toEqual(history);
    expect(ChatHistorySchema.safeParse({ ...history, ownerAccountId: id(7) }).success).toBe(false);
    expect(ChatHistorySchema.safeParse({ ...history, sessions: [session, session] }).success).toBe(false);
    expect(ChatSessionSchema.safeParse({ ...session, id: id(7) }).success).toBe(false);
    expect(ChatSessionSchema.safeParse({ ...session, lastActivityAt: "2026-05-01T10:59:59Z" }).success).toBe(false);
    expect(ChatRequestSchema.safeParse({ ...request, messages }).success).toBe(false);
  });

  it("ends a session at exactly one hour of inactivity, comparing instants across offsets", () => {
    const next = { ...message, id: id(7), createdAt: "2026-05-01T19:59:59.999+08:00" };
    expect(ChatRequestSchema.safeParse({ ...request, messages: [message, next] }).success).toBe(true);
    for (const date of ["2026-05-01T20:00:00+08:00", "2026-05-01T10:59:59Z"]) {
      const messages = [message, { ...next, createdAt: date }];
      expect(ChatRequestSchema.safeParse({ ...request, messages }).success).toBe(false);
      expect(ChatSessionSchema.safeParse({ ...session, lastActivityAt: date, messages }).success).toBe(false);
    }
  });
});

describe("context approved by the app", () => {
  it.each([samples.chatRequest, samples.reportRequest])("keeps address preference independent of nickname in $kind", input => {
    for (const fields of [{}, { nickname: "小晴" }]) {
      const legacy = { ...input, ...fields };
      expect(ChatRequestSchema.parse(legacy)).toStrictEqual(legacy);
      for (const addressPreference of ["你", "妳"]) {
        const payload = { ...legacy, addressPreference };
        expect(ChatRequestSchema.parse(payload)).toStrictEqual(payload);
      }
    }
    for (const addressPreference of ["您", "", null, true])
      expect(ChatRequestSchema.safeParse({ ...input, addressPreference }).success).toBe(false);
  });

  it("rejects private sources, mixed sessions, invalid turns and stale access", () => {
    const tooLong = Array.from({ length: 7 }, (_, i) => ({ ...message, id: id(i + 10), content: "字".repeat(2000) }));
    for (const extra of [
      { consent: false }, { history: [session] }, { records: [] }, { ownAnswers: [] }, { ownerAccountId },
      { messages: [] }, { messages: [message, message] }, { messages: tooLong },
      { messages: [{ ...message, sessionId: id(7) }] }, { messages: [{ ...message, role: "assistant" }] },
      { messages: [{ ...message, role: "system" }] }, { messages: [{ ...message, references: [] }] },
      { memories: [memory, memory] }, { memories: [{ ...memory, aiEnabled: false }] },
      { memories: [{ ...memory, deletedAt: createdAt }] }, { memories: [{ ...memory, timeline: [] }] },
    ]) expect(ChatRequestSchema.safeParse({ ...request, ...extra }).success).toBe(false);
  });

  it("permits only an explicitly selected ready public report, without a new user message", () => {
    const section = { text: "双方都希望能多留些时间，等确认感受之后再讨论下一步。" };
    const reportContext: ReportContext = {
      explicitConsent: true,
      report: {
        version: "paired-report-v0.2", scenarioId: "first-overnight", status: "ready",
        sections: { commonAndDifferences: section, adviceForBoth: section, nextSteps: section },
      },
    };
    const analysis = { ...request, kind: "report", messages: [], reportContext };
    expect(ChatRequestSchema.parse(analysis)).toEqual(analysis);
    expect(ChatRequestSchema.safeParse({ ...request, reportContext }).success).toBe(false);
    expect(ChatRequestSchema.safeParse({ ...request, kind: "report" }).success).toBe(false);
    const { report } = reportContext;
    for (const extra of [
      { explicitConsent: false }, { ownAnswers: [] }, { report: { ...report, status: "paused" } },
      { report: { ...report, sections: { ...report.sections, nextSteps: { ...section, evidence: ["A.concern"] } } } },
    ]) expect(ChatRequestSchema.safeParse({ ...analysis, reportContext: { ...reportContext, ...extra } }).success).toBe(false);
  });

  it("allows a context-free greeting only", () => {
    const greeting = { ...base, consent: true, kind: "greeting", timeZone: "UTC", messages: [], memories: [] };
    expect(ChatRequestSchema.parse(greeting)).toEqual(greeting);
    for (const extra of [
      { messages: [message] }, { memories: [memory] }, { extractMemory: true }, { nickname: "小晴" }, { addressPreference: "你" },
    ]) {
      expect(ChatRequestSchema.safeParse({ ...greeting, ...extra }).success).toBe(false);
    }
  });
});

describe("paired response", () => {
  it("binds response, references and updates to the same approved request and memory versions", () => {
    const pair = { request, response: { ...response, proposal } };
    expect(ChatExchangeSchema.parse(pair)).toEqual(pair);
    for (const extra of [
      { sessionId: id(8) }, { requestId: id(8) },
      { references: [{ id: id(8), version: 2 }] }, { references: [{ id: memory.id, version: 1 }] },
      { references: [...response.references, ...response.references] },
      { proposal: { ...proposal, id: id(8) } }, { proposal: { ...proposal, baseVersion: 1 } },
    ]) expect(ChatExchangeSchema.safeParse({ request, response: { ...response, ...extra } }).success).toBe(false);
    expect(ChatExchangeSchema.safeParse({ ...pair, request: { ...request, extractMemory: false } }).success).toBe(false);
  });

  it.each(["Asia/Tokyo", "Etc/UTC"])("accepts account usage in UTC for a device reporting %s", timeZone => {
    const pair = { request: { ...request, timeZone }, response };
    expect(ChatExchangeSchema.parse(pair)).toEqual(pair);
    const usage = { ...response.usage, localDate: "2026-05-02" };
    expect(ChatExchangeSchema.safeParse({ ...pair, response: { ...response, usage } }).success).toBe(false);
  });

  it("allows a plain fallback but prevents any memory side effects on failure", () => {
    for (const status of ["blocked", "unavailable", "quota-exceeded"]) {
      const fallback = { ...response, status, references: [] };
      expect(ChatResponseSchema.parse(fallback)).toEqual(fallback);
      expect(ChatResponseSchema.safeParse({ ...response, status }).success).toBe(false);
      expect(ChatResponseSchema.safeParse({ ...fallback, proposal }).success).toBe(false);
    }
  });
});
