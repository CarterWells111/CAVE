import {
  CAVE_V2_ROUTES, CHAT_SESSION_IDLE_MS, GREETING_INTERVAL_MS,
  ChatExchangeSchema, ChatRequestSchema, ChatUsageRequestSchema, ChatUsageResponseSchema,
  MemorySyncRequestSchema, MemorySyncResponseSchema,
  type ChatRequest, type ChatResponse, type ChatUsage, type MemoryContext, type MemorySyncRequest, type MemorySyncResponse,
} from "@cave/contracts/v2";
import { Hono, type Context } from "hono";
import { digestOpaqueToken } from "../auth/crypto";
import { AuthServiceError } from "../auth/service";
import type { RateLimitStore } from "../security/rate-limit";
import type { CaveUsageStore } from "../services/cave-usage";
import { assistantAccount, boundedJson, errorBody, parse, requestIdFrom, statusOf, type AssistantAuth } from "./authenticated-http";

// Includes JSON escaping of the bounded message window, ten memory summaries
// and a ready report. Sync additionally permits 220k text units and entry IDs.
const MAX_CHAT_BYTES = 384 * 1024;
const MAX_SYNC_BYTES = 4 * 1024 * 1024;
// Match the Worker bindings. A single chat may need several syncs for
// permission checks, mutation receipts, and paginated pulls.
const PER_MINUTE = { assistant: 5, "assistant-usage": 5, "memory-sync": 60 } as const;

export interface CaveMemoryService {
  sync(accountId: string, request: MemorySyncRequest): Promise<MemorySyncResponse>;
  // Must match the full projection against the current account's active,
  // AI-enabled card and its current version. An ID-only check is insufficient.
  validateMemoryContexts(accountId: string, contexts: readonly MemoryContext[]): Promise<boolean>;
}

type Delivery = Pick<ChatResponse, "status" | "message" | "references" | "proposal" | "suggestions"> & {
  deliveryKind?: "crisis" | "fallback" | "mixed";
};

type Options = {
  repository?: AssistantAuth;
  usage?: CaveUsageStore;
  memory?: CaveMemoryService;
  rateLimitStore: RateLimitStore;
  chat: (request: ChatRequest, signal: AbortSignal) => Promise<Delivery>;
};

function checkedResponse(request: ChatRequest, result: Delivery, usage: ChatUsage): ChatResponse {
  const { deliveryKind, status, message } = result;
  if (deliveryKind !== undefined && (status !== "ok" || request.kind === "greeting"
    || !["crisis", "fallback", "mixed"].includes(deliveryKind))) {
    throw new AuthServiceError("INTERNAL_ERROR", 503);
  }
  // Keep the strict V2 JSON shape. Only ordinary replies may include extras.
  // References must validate together with the text they support.
  const plain = status === "ok" && deliveryKind === undefined;
  const base = {
    contractVersion: "2", requestId: request.requestId, sessionId: request.sessionId,
    usage, status, message, references: plain ? result.references : [],
  };
  if (!plain) return ChatExchangeSchema.parse({ request, response: base }).response;
  const extras = {
    ...(result.suggestions !== undefined && { suggestions: result.suggestions }),
    ...(request.kind === "chat" && result.proposal !== undefined && { proposal: result.proposal }),
  };
  const full = ChatExchangeSchema.safeParse({ request, response: { ...base, ...extras } });
  if (full.success) return full.data.response;
  // Isolate optional-field failures; invalid text or references still fail closed.
  for (const [field, value] of Object.entries(extras)) {
    const pair = ChatExchangeSchema.safeParse({ request, response: { ...base, [field]: value } });
    if (pair.success) return pair.data.response;
  }
  return ChatExchangeSchema.parse({ request, response: base }).response;
}

function nextAllowed(usage: ChatUsage, greeting: boolean): number {
  const reset = Date.parse(usage.resetsAt);
  if (!greeting) return usage.used >= usage.limit ? reset : 0;
  return Math.max(
    usage.greetingsUsed >= usage.greetingLimit ? reset : 0,
    usage.lastGreetingAt ? Date.parse(usage.lastGreetingAt) + GREETING_INTERVAL_MS : 0,
  );
}

export function createCaveRoutes({ repository, usage, memory, rateLimitStore, chat }: Options) {
  const app = new Hono();
  async function execute(
    context: Context,
    bucket: keyof typeof PER_MINUTE,
    action: (accountId: string, input: unknown) => Promise<Response>,
  ) {
    context.header("Cache-Control", "no-store");
    let input: unknown;
    try {
      const accountId = await assistantAccount(context, repository);
      if (bucket === "assistant-usage") {
        const query = new URL(context.req.url).searchParams;
        input = Object.fromEntries(query);
        if ([...query].length !== 3) throw new AuthServiceError("INVALID_REQUEST", 400);
      } else {
        input = await boundedJson(context.req.raw, bucket === "memory-sync" ? MAX_SYNC_BYTES : MAX_CHAT_BYTES);
      }
      const limit = await rateLimitStore.consume(`${bucket}:${await digestOpaqueToken(accountId)}`, PER_MINUTE[bucket], 60_000, Date.now());
      if (!limit.allowed) {
        const retry = Math.max(1, Math.ceil(limit.retryAfterSeconds ?? 60));
        context.header("Retry-After", String(retry));
        return context.json(errorBody("RATE_LIMITED", requestIdFrom(input), retry), 429);
      }
      return await action(accountId, input);
    } catch (error) {
      // Never include exception details, which can contain sync or model data.
      const failure = error instanceof AuthServiceError ? error : new AuthServiceError("INTERNAL_ERROR", 503);
      return context.json(errorBody(failure.code, requestIdFrom(input)), statusOf(failure));
    }
  }

  app.get(CAVE_V2_ROUTES.usage, context => execute(context, "assistant-usage", async (accountId, input) => {
    const request = parse(ChatUsageRequestSchema, input);
    if (!usage) throw new AuthServiceError("INTERNAL_ERROR", 503);
    const snapshot = await usage.read(accountId, request.timeZone, Date.now());
    return context.json(ChatUsageResponseSchema.parse({
      contractVersion: "2", requestId: request.requestId, usage: snapshot,
    }));
  }));

  app.post(CAVE_V2_ROUTES.memorySync, context => execute(context, "memory-sync", async (accountId, input) => {
    const request = parse(MemorySyncRequestSchema, input);
    if (!memory) throw new AuthServiceError("INTERNAL_ERROR", 503);
    const page = MemorySyncResponseSchema.parse(await memory.sync(accountId, request));
    if (page.ownerAccountId !== accountId || page.requestId !== request.requestId) {
      throw new AuthServiceError("INTERNAL_ERROR", 503);
    }
    return context.json(page);
  }));

  app.post(CAVE_V2_ROUTES.chat, context => execute(context, "assistant", async (accountId, input) => {
    const request = parse(ChatRequestSchema, input);
    const { requestId, timeZone, sessionId, kind, memories, messages } = request;
    const last = messages.at(-1);
    const now = Date.now();
    if (last && (now - Date.parse(last.createdAt) >= CHAT_SESSION_IDLE_MS || Date.parse(last.createdAt) > now + 300_000)) {
      throw new AuthServiceError("INVALID_REQUEST", 400);
    }
    if (!usage) throw new AuthServiceError("INTERNAL_ERROR", 503);
    const key = requestId.toLowerCase();
    const duplicate = () => context.json(errorBody("INVALID_REQUEST", requestId), 409);
    const greeting = kind === "greeting";
    const envelope = { contractVersion: "2", requestId, sessionId };
    const exhausted = (snapshot: ChatUsage) => {
      const retry = nextAllowed(snapshot, greeting) - Date.parse(snapshot.measuredAt);
      context.header("Retry-After", String(Math.max(1, Math.ceil(retry / 1000))));
      return context.json(ChatExchangeSchema.parse({ request, response: {
        ...envelope, usage: snapshot, status: "quota-exceeded", references: [],
        message: greeting ? "现在还不到下一次问候的时间。" : "今天的对话次数已用完，明天再聊吧。",
      } }).response, 429);
    };
    const grants = memories.map(({ id, version }) => ({ id, version }));
    const lease = await usage.claim(accountId, key, request, now, grants);
    if (!lease) return duplicate();
    let committed = false;
    try {
      const snapshot = await usage.read(accountId, timeZone, now);
      if (nextAllowed(snapshot, greeting) > now) return exhausted(snapshot);

      const authorized = async () => !memories.length || await memory?.validateMemoryContexts(accountId, memories) === true;
      const denied = () => context.json(errorBody("UNSAFE_CONTEXT", requestId), 403);
      if (!await authorized()) return denied();
      const { signal } = context.req.raw;
      signal.throwIfAborted();
      const result = await chat(request, signal);
      signal.throwIfAborted();
      // A device can revoke access or delete a card while a reply is in flight.
      if (!await authorized()) return denied();
      if (await assistantAccount(context, repository) !== accountId) throw new AuthServiceError("AUTH_UNAUTHORIZED", 401);
      signal.throwIfAborted();
      const response = checkedResponse(request, result, snapshot);
      if (response.status === "unavailable") return context.json(response, 503);
      const delivery = result.deliveryKind;
      if (response.status === "blocked" || delivery === "crisis" || delivery === "fallback") {
        if (!await lease.completeFree(Date.now())) return await authorized() ? duplicate() : denied();
        committed = true;
        if (delivery) context.header("X-Cave-Delivery", delivery);
        return context.json(response);
      }
      if (response.status !== "ok") throw new AuthServiceError("INTERNAL_ERROR", 503);
      const charge = await usage.consumeWithUsage(accountId, timeZone, Date.now(), key, kind, lease);
      if (charge.outcome !== "accepted" && !await authorized()) return denied();
      if (charge.outcome === "duplicate") return duplicate();
      if (charge.outcome === "exhausted") return exhausted(charge.usage);
      committed = true;
      const paid = ChatExchangeSchema.parse({ request, response: { ...response, usage: charge.usage } }).response;
      if (delivery) context.header("X-Cave-Delivery", delivery);
      return context.json(paid);
    } finally {
      if (!committed) await lease.release().catch(() => undefined); // Lost releases expire automatically.
    }
  }));
  return app;
}
