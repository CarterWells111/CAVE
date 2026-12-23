import { AssistantRequestSchema, type AssistantUsage } from "@cave/contracts";
import { Hono } from "hono";
import { digestOpaqueToken } from "../auth/crypto";
import { AuthServiceError } from "../auth/service";
import type { RateLimitStore } from "../security/rate-limit";
import type { CaveUsageStore, RequestLease } from "../services/cave-usage";
import { assistantFallback, type createAssistantService } from "../services/assistant";
import { validateAssistantDelivery } from "../services/assistant-deliverable";
import { assistantAccount, boundedJson, errorBody, parse, statusOf, type AssistantAuth } from "./authenticated-http";

// A valid draft can contain 29,200 text code units across records, history,
// question, title and body. JSON escapes can take six bytes per code unit.
// Keep buffering bounded while allowing the full shared contract to serialize.
export const MAX_ASSISTANT_REQUEST_BYTES = 192 * 1024;

interface LegacyUsage {
  read(accountId: string, now: number): Promise<AssistantUsage>;
  claim?: CaveUsageStore["claim"];
  consume(accountId: string, now: number, requestId: string, lease?: RequestLease): Promise<boolean | "duplicate">;
}

// Old clients know only two windows and have no time zone field. Reuse the
// account's V2 day and expose an unlimited hour for wire compatibility.
export function legacyUsage(store: CaveUsageStore): LegacyUsage {
  return {
    async read(accountId, now) {
      const { used, limit, resetsAt, measuredAt } = await store.read(accountId, undefined, now);
      return { hour: { used: 0, limit: null, resetsAt }, day: { used, limit, resetsAt }, measuredAt };
    },
    claim: store.claim.bind(store),
    async consume(accountId, now, requestId, lease) {
      const result = await store.consume(accountId, undefined, now, requestId, "chat", lease);
      return result === "duplicate" ? result : result === "accepted";
    },
  };
}

export function createAssistantRoutes(options: {
  repository?: AssistantAuth;
  rateLimitStore: RateLimitStore;
  usage?: LegacyUsage;
  service: ReturnType<typeof createAssistantService>;
  providerMode: "mock" | "live";
}) {
  const app = new Hono();
  app.get("/v1/assistant/usage", async context => {
    context.header("Cache-Control", "no-store");
    try {
      const accountId = await assistantAccount(context, options.repository);
      if (!options.usage) return context.json({ code: "USAGE_UNAVAILABLE" }, 503);
      return context.json(await options.usage.read(accountId, Date.now()));
    } catch (error) {
      if (error instanceof AuthServiceError) return context.json(errorBody(error.code), statusOf(error));
      return context.json({ code: "USAGE_UNAVAILABLE" }, 503);
    }
  });
  app.post("/v1/assistant", async context => {
    context.header("Cache-Control", "no-store");
    let lease: RequestLease | null = null;
    try {
      const accountId = await assistantAccount(context, options.repository);
      const input = parse(AssistantRequestSchema, await boundedJson(context.req.raw, MAX_ASSISTANT_REQUEST_BYTES));
      // V1 has no per-send identifier in its payload. Newer clients can pass
      // an idempotency key without changing the legacy body.
      const requestId = (context.req.header("Idempotency-Key") ?? crypto.randomUUID()).toLowerCase();
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(requestId)) {
        throw new AuthServiceError("INVALID_REQUEST", 400);
      }
      const now = Date.now();
      const quotaExceeded = (usage: AssistantUsage, measuredAt: number) => {
        const exhausted = [usage.hour, usage.day].filter(window => window.limit !== null && window.used >= window.limit);
        context.header("Retry-After", String(Math.max(1, ...exhausted.map(window => Math.ceil((Date.parse(window.resetsAt) - measuredAt) / 1000)))));
        return context.json({ code: "AI_QUOTA_EXCEEDED", usage }, 429);
      };
      const limit = await options.rateLimitStore.consume(`assistant:${await digestOpaqueToken(accountId)}`, 5, 60000, now);
      if (!limit.allowed) {
        context.header("Retry-After", "60");
        return context.json(errorBody("RATE_LIMITED", "assistant", 60), 429);
      }
      if (options.usage) {
        if (options.usage.claim) {
          lease = await options.usage.claim(accountId, requestId, input, now);
          if (!lease) return context.json({ code: "DUPLICATE_REQUEST" }, 409);
        }
        const usage = await options.usage.read(accountId, now);
        if ([usage.hour, usage.day].some(window => window.limit !== null && window.used >= window.limit)) return quotaExceeded(usage, now);
      }
      if (context.req.raw.signal.aborted) throw new Error("assistant-request-cancelled");
      const generated = await options.service(input);
      // Only cancellation visible to this runtime can be detected here. A lost
      // connection after the atomic allowance write cannot be safely refunded.
      if (context.req.raw.signal.aborted) throw new Error("assistant-request-cancelled");
      if (await assistantAccount(context, options.repository) !== accountId) {
        throw new AuthServiceError("AUTH_UNAUTHORIZED", 401);
      }
      context.req.raw.signal.throwIfAborted();
      const result = validateAssistantDelivery(input, generated);
      // Serialize and validate the usable answer before touching the allowance.
      const response = context.json(result);
      if (options.usage && result.status === "ok" && result.providerMode === options.providerMode) {
        const answeredAt = Date.now();
        const charged = lease ? await options.usage.consume(accountId, answeredAt, requestId, lease)
          : await options.usage.consume(accountId, answeredAt, requestId);
        if (charged === "duplicate") return context.json({ code: "DUPLICATE_REQUEST" }, 409);
        if (!charged) return quotaExceeded(await options.usage.read(accountId, answeredAt), answeredAt);
        lease = null; // Receipt insertion atomically retires the lease.
      }
      return response;
    } catch (error) {
      if (error instanceof AuthServiceError) return context.json(errorBody(error.code), statusOf(error));
      return context.json(assistantFallback(options.providerMode), 503);
    } finally {
      await lease?.release().catch(() => undefined); // A lost release expires automatically.
    }
  });
  return app;
}
