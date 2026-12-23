import { ApiErrorResponseSchema } from "@cave/contracts";
import {
  CAVE_V2_ROUTES, ChatExchangeSchema, ChatRequestSchema, ChatUsageRequestSchema, ChatUsageResponseSchema,
  type ChatRequest, type ChatResponse, type ChatUsage, type MemoryContext,
} from "@cave/contracts/v2";
import { randomUUID } from "expo-crypto";
import { isAllowedGatewayUrl } from "../../config/gateway";

export class CaveClientError extends Error {
  constructor(readonly code: "configuration" | "invalid-input" | "unauthorized" | "cancelled" |
    "network" | "rate-limit" | "quota-exceeded" | "invalid-response" | "already-submitted" | "unsafe-context") {
    super(code);
    this.name = "CaveClientError";
  }
}

export type CaveClientOptions = {
  baseUrl: string;
  getAccessToken(): Promise<string>;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

function validateRequest(input: ChatRequest) {
  const parsed = ChatRequestSchema.safeParse(input);
  if (!parsed.success || (parsed.data.kind === "report" && parsed.data.extractMemory)) {
    throw new CaveClientError("invalid-input");
  }
  return parsed.data;
}

async function readBody(response: Response, maxBytes: number, requestId: string): Promise<unknown> {
  // The gateway does not cache private replies. A duplicate can only refresh usage.
  if (response.status === 409) throw new CaveClientError("already-submitted");
  if (response.status === 401) throw new CaveClientError("unauthorized");
  if (!response.ok && response.status !== 429 && response.status !== 403) throw new CaveClientError("network");
  if (response.status === 403) maxBytes = 4_096;
  if (Number(response.headers?.get("content-length")) > maxBytes) throw new CaveClientError("invalid-response");
  const text = await response.text();
  if (text.length > maxBytes || (text.length * 3 > maxBytes && new TextEncoder().encode(text).length > maxBytes)) {
    throw new CaveClientError("invalid-response");
  }
  let body: unknown;
  try { body = JSON.parse(text); }
  catch { throw new CaveClientError(response.status === 429 ? "rate-limit" : "invalid-response"); }
  if (response.status === 403) {
    const error = ApiErrorResponseSchema.safeParse(body);
    throw new CaveClientError(error.success && error.data.requestId === requestId && error.data.code === "UNSAFE_CONTEXT"
      ? "unsafe-context" : "unauthorized");
  }
  if (response.status === 429) {
    if (body && typeof body === "object" && "status" in body && body.status === "quota-exceeded") return body;
    throw new CaveClientError("rate-limit");
  }
  return body;
}

export function createCaveClient(options: CaveClientOptions) {
  async function authenticated<T>(
    signal: AbortSignal, perform: (base: string, init: RequestInit) => Promise<T>,
  ): Promise<T> {
    if (signal.aborted) throw new CaveClientError("cancelled");
    if (!isAllowedGatewayUrl(options.baseUrl, __DEV__)) throw new CaveClientError("configuration");
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    // End waits on token refresh and local storage too, even if they don't take a signal.
    const interrupted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(new CaveClientError(
        signal.aborted ? "cancelled" : "network",
      )), { once: true });
    });
    const timer = setTimeout(abort, options.timeoutMs ?? 35_000);
    try {
      const token = await Promise.race([options.getAccessToken(), interrupted]);
      if (!token.trim() || /\s/u.test(token)) throw new CaveClientError("unauthorized");
      if (controller.signal.aborted) throw new CaveClientError("cancelled");
      const result = await Promise.race([perform(new URL(options.baseUrl).origin, {
        cache: "no-store", redirect: "error", signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      }), interrupted]);
      if (signal.aborted) throw new CaveClientError("cancelled");
      return result;
    } catch (error) {
      if (signal.aborted) throw new CaveClientError("cancelled");
      if (error instanceof CaveClientError) throw error;
      throw new CaveClientError("network");
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }

  const fetch = options.fetch ?? globalThis.fetch;
  return {
    async send(
      input: ChatRequest, signal: AbortSignal, refresh?: () => Promise<MemoryContext[]>,
    ): Promise<ChatResponse> {
      const request = validateRequest(input);
      return authenticated(signal, async (base, init) => {
        // Recheck access after the asynchronous token lookup, on every attempt.
        const sent = request.kind !== "greeting" && refresh
          ? validateRequest({ ...request, memories: await refresh() }) : request;
        if (init.signal?.aborted) throw new CaveClientError("cancelled");
        const response = await fetch(base + CAVE_V2_ROUTES.chat, {
          ...init, method: "POST", body: JSON.stringify(sent),
        });
        // A full create proposal can contain 200 entries of 1,000 escaped characters each.
        const parsed = ChatExchangeSchema.safeParse({ request: sent, response: await readBody(response, 1_500_000, sent.requestId) });
        if (!parsed.success) throw new CaveClientError("invalid-response");
        return parsed.data.response;
      });
    },

    async usage(timeZone: string, signal: AbortSignal): Promise<ChatUsage> {
      const query = ChatUsageRequestSchema.safeParse({ timeZone, contractVersion: "2", requestId: randomUUID() });
      if (!query.success) throw new CaveClientError("invalid-input");
      return authenticated(signal, async (base, init) => {
        const { requestId, contractVersion } = query.data;
        const url = `${base}${CAVE_V2_ROUTES.usage}?timeZone=${encodeURIComponent(timeZone)}&contractVersion=${contractVersion}&requestId=${requestId}`;
        const body = await readBody(await fetch(url, { ...init, method: "GET" }), 4_096, requestId);
        const envelope = ChatUsageResponseSchema.safeParse(body);
        if (!envelope.success || envelope.data.requestId !== requestId) throw new CaveClientError("invalid-response");
        return envelope.data.usage;
      });
    },
  };
}
