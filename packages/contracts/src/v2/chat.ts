import { z } from "zod";
import { PublicRoomReportSchema } from "../rooms";
import { Envelope, Id, Timestamp } from "./common";
import { MemoryContextSchema, MemoryProposalSchema, MemoryReferenceSchema } from "./memory";
import { ChatUsageSchema, TimeZoneSchema } from "./usage";

export const CHAT_SESSION_IDLE_MS = 60 * 60 * 1000;
const MessageText = z.string().trim().min(1).max(2000);

export const ChatMessageSchema = z.strictObject({
  id: Id,
  sessionId: Id,
  role: z.enum(["user", "assistant"]),
  content: MessageText,
  createdAt: Timestamp,
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

function uniqueIds(items: { id: string }[]) {
  return new Set(items.map(item => item.id.toLowerCase())).size === items.length;
}

function continuous(previous: string, next: string) {
  const gap = Date.parse(next) - Date.parse(previous);
  return gap >= 0 && gap < CHAT_SESSION_IDLE_MS;
}

// The app separately checks expiry against its clock before selecting any context.
function inSession(sessionId: string, messages: ChatMessage[]) {
  return uniqueIds(messages) && messages.every((message, index) => {
    const previous = messages[index - 1];
    return message.sessionId === sessionId && (!previous || continuous(previous.createdAt, message.createdAt));
  });
}

// Local only. A full conversation can be longer than the bounded window sent to the gateway.
export const ChatSessionSchema = z.strictObject({
  id: Id,
  ownerAccountId: Id,
  startedAt: Timestamp,
  lastActivityAt: Timestamp,
  messages: z.array(ChatMessageSchema),
}).refine(session => {
  const { id, messages, startedAt, lastActivityAt } = session;
  return inSession(id, messages)
    && continuous(startedAt, messages[0]?.createdAt ?? lastActivityAt)
    && continuous(messages.at(-1)?.createdAt ?? startedAt, lastActivityAt);
}, "Messages must be unique, ordered and within one active session");
export type ChatSession = z.infer<typeof ChatSessionSchema>;

export const ChatHistorySchema = z.strictObject({
  ownerAccountId: Id,
  sessions: z.array(ChatSessionSchema),
}).refine(({ ownerAccountId, sessions }) =>
  uniqueIds(sessions) && sessions.every(session => session.ownerAccountId === ownerAccountId),
"History requires unique sessions from one account");
export type ChatHistory = z.infer<typeof ChatHistorySchema>;

export const ReportContextSchema = z.strictObject({
  explicitConsent: z.literal(true),
  report: PublicRoomReportSchema.options[0], // Only the ready, public projection.
});
export type ReportContext = z.infer<typeof ReportContextSchema>;

const RequestBase = {
  ...Envelope,
  consent: z.literal(true),
  timeZone: TimeZoneSchema,
  sessionId: Id,
};
const Messages = z.array(ChatMessageSchema).max(24);
const Conversation = {
  ...RequestBase,
  memories: z.array(MemoryContextSchema).max(10).refine(uniqueIds, "Duplicate memory"),
  extractMemory: z.boolean().optional(),
  includeSuggestions: z.boolean().optional(),
  firstChat: z.boolean().optional(),
  nickname: z.string().trim().min(1).max(96).optional(),
  addressPreference: z.enum(["你", "妳"]).optional(),
};

export const ChatRequestSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...Conversation,
    kind: z.literal("chat"),
    messages: Messages.min(1).refine(items => items.at(-1)?.role === "user", "Expected a new user message"),
  }),
  z.strictObject({
    ...Conversation,
    kind: z.literal("report"),
    messages: Messages,
    reportContext: ReportContextSchema,
  }),
  z.strictObject({
    ...RequestBase,
    kind: z.literal("greeting"),
    messages: z.tuple([]),
    memories: z.tuple([]),
  }),
]).refine(({ sessionId, messages }) => inSession(sessionId, messages), "Invalid session context")
  .refine(({ messages }) => messages.reduce((sum, item) => sum + item.content.length, 0) <= 12000,
    "Message window too long");
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

// Keep the Chinese prose rule in sync with mobile and gateway isChineseProse.
function isChineseProse(text: string) {
  const han = (text.match(/\p{Script=Han}/gu) ?? []).length;
  const latin = (text.match(/[A-Za-z]/gu) ?? []).length;
  return han > 0 && latin <= han * 1.5;
}

// Reject line breaks before trimming, then compare the displayed suggestions.
const Suggestion = z.string().regex(/^[^\r\n\v\f\u0085\u2028\u2029]*$/u).trim()
  .refine(text => text.length <= 96 && Array.from(text).length <= 48, {
    message: "Suggestion exceeds 48 characters", abort: true,
  })
  .refine(isChineseProse, "Expected Chinese text");
const Suggestions = z.array(Suggestion).min(1).max(3)
  .refine(items => new Set(items).size === items.length, "Duplicate suggestion");

export const ChatResponseSchema = z.strictObject({
  ...Envelope,
  sessionId: Id,
  status: z.enum(["ok", "blocked", "unavailable", "quota-exceeded"]),
  message: MessageText,
  usage: ChatUsageSchema,
  references: z.array(MemoryReferenceSchema).max(10).refine(uniqueIds, "Duplicate reference"),
  proposal: MemoryProposalSchema.optional(),
  suggestions: Suggestions.optional(),
}).refine(response => response.status === "ok" || (!response.references.length && !response.proposal),
  "Only successful responses may reference or propose memories")
  .refine(response => response.status === "ok" || !response.suggestions,
    "Only successful responses may include suggestions");
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

// Parse the pair before using any references or applying a proposal. The app must
// still recheck ownership, version and access against its latest local state.
export const ChatExchangeSchema = z.strictObject({
  request: ChatRequestSchema,
  response: ChatResponseSchema,
}).superRefine(({ request, response }, ctx) => {
  // The account's effective usage time zone can differ from this device's zone.
  if (response.requestId !== request.requestId || response.sessionId !== request.sessionId) {
    ctx.addIssue({ code: "custom", message: "Response does not match this request" });
  }
  if (response.suggestions && (request.kind === "greeting" || request.includeSuggestions !== true)) {
    ctx.addIssue({ code: "custom", path: ["response", "suggestions"], message: "Suggestions not requested" });
  }
  const allowed = new Map(request.memories.map(memory => [memory.id, memory.version]));
  if (response.references.some(ref => allowed.get(ref.id) !== ref.version)) {
    ctx.addIssue({ code: "custom", message: "Reference outside the approved context" });
  }
  const { proposal } = response;
  if (!proposal) return;
  if (request.kind === "greeting" || request.extractMemory !== true) {
    ctx.addIssue({ code: "custom", message: "Extraction not requested" });
  }
  if (proposal.kind === "update" && allowed.get(proposal.id) !== proposal.baseVersion) {
    ctx.addIssue({ code: "custom", message: "Update outside the approved context" });
  }
});
export type ChatExchange = z.infer<typeof ChatExchangeSchema>;
