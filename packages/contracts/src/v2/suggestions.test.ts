import { describe, expect, it } from "vitest";
import {
  ChatExchangeSchema, ChatHistorySchema, ChatRequestSchema, ChatResponseSchema, MemoryCardSchema,
  MemoryProposalSchema, type ChatRequest, type ChatResponse,
} from "@cave/contracts/v2";
import { caveV2Examples as samples } from "@cave/contracts/v2/examples";

const suggestions = ["怎么开口？", "可以试试 10 分钟吗？", "如何用 AI 练习表达？"];
function reply({ contractVersion, requestId, sessionId }: ChatRequest): ChatResponse {
  return {
    contractVersion, requestId, sessionId, status: "ok", message: "我们可以先聊聊你的感受。",
    usage: samples.usage, references: [],
  };
}

describe("optional follow-up suggestions", () => {
  it.each([samples.chatRequest, samples.reportRequest])("requires explicit opt-in for $kind", base => {
    const plain = reply(base);
    const response = { ...plain, suggestions };
    const request = { ...base, includeSuggestions: true };
    expect(ChatExchangeSchema.parse({ request, response })).toEqual({ request, response });
    expect(ChatExchangeSchema.parse({ request, response: plain }).response).toEqual(plain);
    for (const input of [base, { ...base, includeSuggestions: false }]) {
      expect(ChatExchangeSchema.parse({ request: input, response: plain }).response).toEqual(plain);
      expect(ChatExchangeSchema.safeParse({ request: input, response }).success).toBe(false);
    }
    expect(ChatRequestSchema.safeParse({ ...base, includeSuggestions: "true" }).success).toBe(false);
  });

  it("keeps greetings and unsuccessful replies free of suggestions", () => {
    const request = samples.greetingRequest;
    const response = reply(request);
    expect(ChatExchangeSchema.parse({ request, response })).toEqual({ request, response });
    for (const includeSuggestions of [true, false])
      expect(ChatRequestSchema.safeParse({ ...request, includeSuggestions }).success).toBe(false);
    expect(ChatExchangeSchema.safeParse({ request, response: { ...response, suggestions } }).success).toBe(false);
    for (const status of ["blocked", "unavailable", "quota-exceeded"])
      expect(ChatResponseSchema.safeParse({ ...response, status, suggestions }).success).toBe(false);
  });

  it.each([1, 2, 3])("preserves %i requested suggestions in order", count => {
    const request = { ...samples.chatRequest, includeSuggestions: true };
    const response = { ...reply(request), suggestions: suggestions.slice(0, count) };
    expect(ChatExchangeSchema.parse({ request, response }).response).toEqual(response);
  });

  it("trims three distinct single-line Chinese prompts of 1–48 Unicode code points", () => {
    const response = samples.chatResponse;
    const limit = "字".repeat(47) + "𠮷";
    const valid = [" 好 ", limit, "　如何用 AI 练习 5 分钟？　"];
    expect(ChatResponseSchema.parse({ ...response, suggestions: valid }).suggestions)
      .toEqual(["好", limit, "如何用 AI 练习 5 分钟？"]);
    for (const invalid of [null, "提问", [], [...suggestions, "再试试"], ["好", " 好 ", "聊聊"]])
      expect(ChatResponseSchema.safeParse({ ...response, suggestions: invalid }).success).toBe(false);
    for (const text of [
      1, "", "　 ", "hello", "？！", limit + "字", "\n你好", "你好\r", "你\n好", "你\u2028好", "你\u2029好",
    ]) {
      expect(ChatResponseSchema.safeParse({ ...response, suggestions: [text, "再想想", "聊聊"] }).success).toBe(false);
    }
  });

  it.each([
    ["Can you tell me more about this 好", false],
    ["聊聊 CBT", true],
    ["聊聊 MBTI", false],
    ["\u{2a700}", true],
  ] as const)("checks Chinese prose in %s using the app and gateway rule", (text, valid) => {
    const response = { ...samples.chatResponse, suggestions: [text, "再想想", "聊聊"] };
    expect(ChatResponseSchema.safeParse(response).success).toBe(valid);
  });

  it("does not accept suggestions in persisted messages, cards or memory proposals", () => {
    const history = samples.history;
    const sessions = history.sessions.map(session => ({
      ...session, messages: session.messages.map(message => ({ ...message, suggestions })),
    }));
    expect(ChatHistorySchema.safeParse({ ...history, sessions }).success).toBe(false);
    expect(MemoryCardSchema.safeParse({ ...samples.syncResponse.changes[0], suggestions }).success).toBe(false);
    expect(MemoryProposalSchema.safeParse({ ...samples.chatResponse.proposal, suggestions }).success).toBe(false);
  });
});
