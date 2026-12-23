import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { ApiErrorResponseSchema } from "@cave/contracts";
import {
  CAVE_V2_ROUTES as routes, ChatExchangeSchema, ChatUsageResponseSchema, MemorySyncResponseSchema,
} from "@cave/contracts/v2";
import { caveV2Examples as fixtures } from "@cave/contracts/v2/examples";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, createWorkerRateLimitStore } from "../src/app";
import { digestOpaqueToken } from "../src/auth/crypto";
import { D1AuthRepository } from "../src/auth/d1-auth-repository";
import { createCaveRoutes } from "../src/routes/cave";
import { InMemoryRateLimitStore } from "../src/security/rate-limit";
import { D1CaveUsageStore } from "../src/services/cave-usage";
import { caveD1 } from "./cave-d1";

const { chatRequest, greetingRequest, reportRequest, usageRequest, syncRequest, syncResponse } = fixtures;
const now = Date.parse(fixtures.usage.measuredAt);
const owner = syncResponse.ownerAccountId;
const token = "cave_at_" + "x".repeat(43);
const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const usagePath = routes.usage + "?" + new URLSearchParams(usageRequest);
const chat = { ...chatRequest, memories: [] };
const legacy = { mode: "summarize", consent: true, records: [{ id: "local", text: "今天和朋友一起散步。" }] };
const databases: DatabaseSync[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const db of databases.splice(0)) db.close();
});

function completion(value: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(value) } }] }),
    { headers: { "content-type": "application/json" } });
}

async function signIn(db: DatabaseSync, account: string, access: string) {
  db.prepare("INSERT INTO auth_accounts VALUES (?, ?, 1, '2026-01-01')").run(account, crypto.randomUUID());
  db.prepare(`INSERT INTO auth_sessions (id, account_id, access_digest, access_expires_at, refresh_digest,
    refresh_expires_at, created_at, last_seen_at) VALUES (?, ?, ?, '2099-01-01', ?,
    '2099-01-01', '2026-01-01', '2026-01-01')`).run(crypto.randomUUID(), account, await digestOpaqueToken(access), crypto.randomUUID());
}

async function harness(options: { noKey?: boolean; mock?: boolean; workerLimits?: boolean } = {}) {
  vi.spyOn(Date, "now").mockReturnValue(now);
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  for (const migration of ["0001_auth", "0003_assistant_usage", "0106_memories", "0109_cave_usage"]) {
    db.exec(readFileSync(new URL(`../migrations/${migration}.sql`, import.meta.url), "utf8"));
  }
  await signIn(db, owner, token);
  for (const [index, card] of chatRequest.memories.entries()) {
    db.prepare("INSERT INTO memory_cards VALUES (?, ?, ?, ?, 'fixture')").run(owner, card.id, card.version, index + 1);
  }
  const binding = caveD1(db);
  const fetch = vi.fn(async () => completion({ reply: "我们可以一起想想怎样表达自己的界限。", references: [] }));
  const logger = vi.fn();
  const sync = vi.fn(async (_accountId: string, request: { requestId: string }) => ({
    ...syncResponse, requestId: request.requestId,
  }));
  const validateMemoryContexts = vi.fn(async () => true);
  const createMemoryService = vi.fn(() => ({ sync, validateMemoryContexts }));
  const rateLimitStore = options.workerLimits ? createWorkerRateLimitStore({
    TURN_RATE_LIMITER: localBinding(10),
    DEBRIEF_RATE_LIMITER: localBinding(5),
    MEMORY_SYNC_RATE_LIMITER: localBinding(60),
  }) : new InMemoryRateLimitStore();
  const createGateway = () => createApp({
    AUTH_DB: binding, MODEL_MODE: options.mock ? "mock" : "live", MODEL_NAME: "synthetic",
    MODEL_BASE_URL: "https://synthetic.invalid", MODEL_API_KEY: "synthetic",
    POLICY_VERSION: "p", PROMPT_VERSION: "p",
    ...(options.noKey ? {} : { MEMORY_ENCRYPTION_KEY_V1: "ab".repeat(32) }),
  }, { fetch, logger, rateLimitStore, cave: { createMemoryService, buildCavePersona: () => "请用中文回应。" } });
  const gateway = createGateway();
  const post = (body: unknown, path = routes.chat as string, extra = {}, signal?: AbortSignal) =>
    createGateway().request(path, { method: "POST", headers: { ...headers, ...extra }, body: JSON.stringify(body), signal });
  const usage = async () => {
    const response = await gateway.request(usagePath, { headers });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const result = ChatUsageResponseSchema.parse(await response.json());
    expect(result.requestId).toBe(usageRequest.requestId);
    return result.usage;
  };
  const store = new D1CaveUsageStore(binding);
  const stubChat = (deliver: Parameters<typeof createCaveRoutes>[0]["chat"]) => {
    const app = createCaveRoutes({
      repository: new D1AuthRepository(binding), usage: store, memory: createMemoryService(),
      rateLimitStore, chat: deliver,
    });
    return (request: unknown) => app.request(routes.chat, { method: "POST", headers, body: JSON.stringify(request) });
  };
  return { db, gateway, post, fetch, logger, sync, validateMemoryContexts, createMemoryService, usage, store, stubChat };
}

function localBinding(limit: number) {
  const store = new InMemoryRateLimitStore();
  return { async limit({ key }: { key: string }) {
    return { success: (await store.consume(key, limit, 60_000, Date.now())).allowed };
  } };
}

async function expectError(response: Response, status: number, code: string, requestId?: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const error = ApiErrorResponseSchema.parse(await response.json());
  expect(error.code).toBe(code);
  if (requestId) expect(error.requestId).toBe(requestId);
}

describe("CAVE V2.1 chat delivery", () => {
  const request = { ...chatRequest, includeSuggestions: true };
  const suggestions = ["怎样说不？", "我可以寻求哪些帮助？", "下次该怎么表达？"];
  const { message, references, proposal } = fixtures.chatResponse;

  it.each(["crisis", "fallback", "mixed", "blocked"] as const)("isolates %s and seals the logical request", async kind => {
    const h = await harness();
    const deliver = vi.fn(async () => ({
      message, references, proposal, suggestions,
      ...(kind === "blocked" ? { status: "blocked" as const } : { status: "ok" as const, deliveryKind: kind }),
    }));
    const send = h.stubChat(deliver);
    const result = await send(request);
    expect(result.status).toBe(200);
    expect(result.headers.get("X-Cave-Delivery")).toBe(kind === "blocked" ? null : kind);
    const { response } = ChatExchangeSchema.parse({ request, response: await result.json() });
    expect(response).toMatchObject({ status: kind === "blocked" ? "blocked" : "ok", message, references: [] });
    expect(response).not.toHaveProperty("suggestions");
    expect(response).not.toHaveProperty("proposal");
    expect(response.usage).toMatchObject({ used: kind === "mixed" ? 1 : 0, greetingsUsed: 0 });
    vi.spyOn(Date, "now").mockReturnValue(now + 65_000);
    const retry = await send(request);
    expect(retry.headers.get("X-Cave-Delivery")).toBeNull();
    await expectError(retry, 409, "INVALID_REQUEST");
    expect(deliver).toHaveBeenCalledOnce();
    expect(await h.usage()).toMatchObject({ used: kind === "mixed" ? 1 : 0, greetingsUsed: 0 });
  });

  it("drops only the invalid extra from ordinary answers", async () => {
    const h = await harness();
    const send = h.stubChat(async () => ({ status: "ok", message, references, suggestions, proposal }));
    for (const field of ["includeSuggestions", "extractMemory"]) {
      const input = { ...request, requestId: crypto.randomUUID(), [field]: false };
      const result = await send(input);
      expect(result.headers.get("X-Cave-Delivery")).toBeNull();
      const { response } = ChatExchangeSchema.parse({ request: input, response: await result.json() });
      expect(response).toMatchObject({ message, references, ...(field === "includeSuggestions" ? { proposal } : { suggestions }) });
      expect(response).not.toHaveProperty(field === "includeSuggestions" ? "suggestions" : "proposal");
    }
  });

  it("rechecks memory on delivery and retry even without explicit references", async () => {
    const h = await harness();
    const deliver = vi.fn(async () => ({ status: "ok" as const, deliveryKind: "mixed" as const, message, references: [] }));
    const send = h.stubChat(deliver);
    h.validateMemoryContexts.mockResolvedValueOnce(true).mockResolvedValue(false);
    for (let attempt = 0; attempt < 2; attempt++) {
      const denied = await send(request);
      expect(denied.headers.get("X-Cave-Delivery")).toBeNull();
      await expectError(denied, 403, "UNSAFE_CONTEXT");
    }
    expect(deliver).toHaveBeenCalledOnce();
    expect((await h.usage()).used).toBe(0);
  });

  it.each(["mixed", "crisis"] as const)("fences %s if revocation races the final write", async deliveryKind => {
    const h = await harness();
    const send = h.stubChat(async () => ({ status: "ok", deliveryKind, message, references: [] }));
    h.validateMemoryContexts.mockResolvedValueOnce(true).mockImplementationOnce(async () => {
      // The final projection lookup completed just before a concurrent sync.
      h.db.exec("UPDATE memory_cards SET version = version + 1");
      return true;
    }).mockResolvedValue(false);
    const result = await send(request);
    await expectError(result, 403, "UNSAFE_CONTEXT");
    expect(result.headers.get("X-Cave-Delivery")).toBeNull();
    expect(h.validateMemoryContexts).toHaveBeenCalledTimes(3);
    expect(h.db.prepare("SELECT 1 FROM cave_usage_events").get()).toBeUndefined();
    expect(h.db.prepare("SELECT payload_digest, lease_id FROM cave_usage_leases").get())
      .toMatchObject({ payload_digest: expect.stringMatching(/^[a-f0-9]{64}$/u), lease_id: null });
  });

  it("drops a free delivery when its account session was revoked during generation", async () => {
    const h = await harness();
    const send = h.stubChat(async () => {
      h.db.exec("UPDATE auth_sessions SET revoked_at='2026-01-02'");
      return { status: "ok", deliveryKind: "fallback", message, references: [] };
    });
    const denied = await send(request);
    expect(denied.headers.get("X-Cave-Delivery")).toBeNull();
    await expectError(denied, 401, "AUTH_UNAUTHORIZED");
    expect((await h.store.read(owner, request.timeZone, now)).used).toBe(0);
  });
});

describe("CAVE V2 routes through createApp", () => {
  it("requires active Bearer sessions on every route and never trusts account fields", async () => {
    const h = await harness();
    for (const path of [routes.chat, routes.memorySync, usagePath]) {
      await expectError(await h.gateway.request(path, { method: path === usagePath ? "GET" : "POST" }), 401, "AUTH_UNAUTHORIZED");
    }
    await expectError(await h.post({ ...chat, accountId: owner }), 400, "INVALID_REQUEST", chat.requestId);
    await expectError(await h.post({ ...syncRequest, ownerAccountId: owner }, routes.memorySync), 400, "INVALID_REQUEST");
    for (const path of [routes.usage + "?timeZone=UTC", usagePath + "&timeZone=UTC", usagePath.replace("Asia%2FShanghai", "Unknown")]) {
      await expectError(await h.gateway.request(path, { headers }), 400, "INVALID_REQUEST");
    }
    h.db.exec("UPDATE auth_sessions SET revoked_at='2026-01-02'");
    await expectError(await h.post(chat), 401, "AUTH_UNAUTHORIZED");
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.sync).not.toHaveBeenCalled();
  });

  it("shares the daily budget across V1, V2 and report analysis, with no product hour cap", async () => {
    const h = await harness();
    for (let n = 0; n < 47; n++) {
      expect(await h.store.consume(owner, chat.timeZone, now, crypto.randomUUID(), "chat")).toBe("accepted");
    }
    const legacyKey = crypto.randomUUID();
    h.fetch.mockResolvedValueOnce(completion({
      status: "ok", message: "你记录了一次散步。", summary: "我和朋友散步了。", observations: [],
    }));
    expect((await h.post(legacy, "/v1/assistant", { "Idempotency-Key": legacyKey })).status).toBe(200);
    expect((await h.post(legacy, "/v1/assistant", { "Idempotency-Key": legacyKey })).status).toBe(409);
    for (const [request, count] of [[chat, 49], [reportRequest, 50]] as const) {
      const result = await h.post(request);
      expect(result.status).toBe(200);
      expect(ChatExchangeSchema.parse({ request, response: await result.json() }).response.usage.used).toBe(count);
    }
    const denied = await h.post({ ...chat, requestId: crypto.randomUUID(), includeSuggestions: true });
    expect(denied.status).toBe(429);
    expect(Number(denied.headers.get("Retry-After"))).toBeGreaterThan(0);
    const exhausted = await denied.json();
    expect(exhausted).toMatchObject({ status: "quota-exceeded", usage: { used: 50 } });
    expect(exhausted).not.toHaveProperty("suggestions");
    vi.spyOn(Date, "now").mockReturnValue(now + 60_000);
    const legacyDenied = await h.post(legacy, "/v1/assistant");
    expect(legacyDenied.status).toBe(429);
    expect(await legacyDenied.json()).toMatchObject({ code: "AI_QUOTA_EXCEEDED", usage: { day: { used: 50 }, hour: { limit: null } } });
    const greeting = await h.post(greetingRequest);
    expect(await greeting.json()).toMatchObject({ status: "ok", usage: { used: 50, greetingsUsed: 1 } });
    const tooSoon = await h.post({ ...greetingRequest, requestId: crypto.randomUUID() });
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.headers.get("Retry-After")).toBe("14400");
    expect(h.fetch).toHaveBeenCalledTimes(3);
  });

  it("retries only suggestions in an authorized chat, never resends a report or charges extra", async () => {
    const h = await harness();
    const request = { ...chatRequest, includeSuggestions: true };
    h.validateMemoryContexts.mockResolvedValueOnce(false);
    await expectError(await h.post(request), 403, "UNSAFE_CONTEXT");
    expect(h.fetch).not.toHaveBeenCalled();
    expect((await h.usage()).used).toBe(0);
    const { message, references } = fixtures.chatResponse;
    const recovered = ["改时间怎么开口比较自然？"];
    h.fetch.mockResolvedValueOnce(completion({ reply: message, references, suggestions: [null] }))
      .mockResolvedValueOnce(completion({ suggestions: recovered }))
      .mockResolvedValueOnce(completion({ reply: "你们都期待一起过周末，想先聊聊怎么安排睡前的安静时间吗？" }));
    for (const [input, used] of [[request, 1], [{ ...reportRequest, includeSuggestions: true }, 2]] as const) {
      const result = await h.post(input);
      expect(result.status).toBe(200);
      const { response } = ChatExchangeSchema.parse({ request: input, response: await result.json() });
      expect(response.suggestions).toEqual(used === 1 ? recovered : undefined);
      expect(response.usage.used).toBe(used);
      if (used === 1) expect(response).toMatchObject({ message, references });
      else expect(response).not.toHaveProperty("proposal");
      expect(h.fetch).toHaveBeenCalledTimes(used + 1);
    }
    await expectError(await h.post(request), 409, "INVALID_REQUEST");
    expect((await h.usage()).used).toBe(2);
    expect(h.fetch).toHaveBeenCalledTimes(3);
  });

  it("keeps an approved emotional support reply when the optional generation is rate limited", async () => {
    const h = await harness();
    const question = "除了难过，还可能有哪些感受？";
    const reply = "除了难过，也可能有委屈、失落，或者只是有点累。哪一种更像现在的感受？";
    const input = { ...chat, includeSuggestions: true, messages: [{ ...chat.messages[0]!, content: question }] };
    h.fetch.mockResolvedValueOnce(completion({ reply }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    const result = await h.post(input);
    expect(result.status).toBe(200);
    const { response } = ChatExchangeSchema.parse({ request: input, response: await result.json() });
    expect(response).toMatchObject({ status: "ok", message: reply, usage: { used: 1 } });
    expect(response).not.toHaveProperty("suggestions");
    expect(h.fetch).toHaveBeenCalledTimes(2);
    const logs = JSON.stringify(h.logger.mock.calls);
    expect(logs).not.toContain(question);
    expect(logs).not.toContain(reply);
    const events = h.logger.mock.calls.map(([line]) => JSON.parse(line));
    expect(events).toContainEqual({ event: "cave.chat", stage: "initial", outcome: "accepted" });
    expect(events).toContainEqual({
      event: "cave.suggestions", initialAccepted: 0, initialRejected: 0,
      retried: 1, retryAccepted: 0, retryRejected: 0, shown: 0,
    });
  });

  it.each(["revoked", "expired", "deleted", "reassigned"])("discards a V1 reply if access is %s during generation", async change => {
    const h = await harness();
    const key = crypto.randomUUID();
    const send = () => h.post(legacy, "/v1/assistant", { "Idempotency-Key": key });
    const summary = "我和朋友散步了。";
    const reply = () => completion({ status: "ok", message: "你记录了一次散步。", summary, observations: [] });
    let finish!: (value: Response) => void;
    h.fetch.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
    const pending = send();
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
    if (change === "revoked") h.db.exec("UPDATE auth_sessions SET revoked_at='2026-01-02'");
    if (change === "expired") h.db.prepare("UPDATE auth_sessions SET access_expires_at=?").run(new Date(now).toISOString());
    if (change === "deleted") h.db.exec("DELETE FROM auth_accounts");
    if (change === "reassigned") {
      const other = crypto.randomUUID();
      await signIn(h.db, other, "cave_at_" + "y".repeat(43));
      h.db.prepare("UPDATE auth_sessions SET account_id=? WHERE account_id=?").run(other, owner);
    }
    finish(reply());
    const response = await pending;
    await expectError(response.clone(), 401, "AUTH_UNAUTHORIZED");
    expect(await response.text()).not.toContain(summary);
    expect(JSON.stringify(h.logger.mock.calls)).not.toContain(summary);
    expect(h.db.prepare("SELECT 1 FROM cave_usage_events").get()).toBeUndefined();
    expect(h.db.prepare("SELECT 1 FROM cave_usage_leases WHERE lease_id IS NOT NULL").get()).toBeUndefined();
    if (change === "revoked") {
      const renewed = "cave_at_" + "z".repeat(43);
      h.db.prepare("UPDATE auth_sessions SET revoked_at=NULL, access_digest=?").run(await digestOpaqueToken(renewed));
      const retry = () => h.post(legacy, "/v1/assistant", { "Idempotency-Key": key, authorization: `Bearer ${renewed}` });
      h.fetch.mockResolvedValueOnce(reply());
      expect((await retry()).status).toBe(200);
      expect((await retry()).status).toBe(409);
      expect((await h.store.read(owner, undefined, now)).used).toBe(1);
      expect(h.fetch).toHaveBeenCalledTimes(2);
    }
  });

  it("does not deliver or charge when V1 is cancelled during the final account lookup", async () => {
    const h = await harness();
    const controller = new AbortController();
    h.fetch.mockImplementationOnce(async () => {
      const lookup = D1AuthRepository.prototype.findAccountById;
      vi.spyOn(D1AuthRepository.prototype, "findAccountById").mockImplementationOnce(async function (this: D1AuthRepository, id) {
        controller.abort();
        return lookup.call(this, id);
      });
      return completion({ status: "ok", message: "你记录了一次散步。", summary: "我和朋友散步了。", observations: [] });
    });
    const result = await h.post(legacy, "/v1/assistant", {}, controller.signal);
    expect(result.status).toBe(503);
    expect(await result.json()).toMatchObject({ status: "unavailable" });
    expect((await h.usage()).used).toBe(0);
  });

  it("deduplicates concurrent and modified retries without storing a reply", async () => {
    const h = await harness({ mock: true });
    const retries = await Promise.all([h.post(chat), h.post(chat)]);
    expect(retries.map(result => result.status).sort()).toEqual([200, 409]);
    await expectError(await h.post({ ...chat, nickname: "合成称呼" }), 409, "INVALID_REQUEST", chat.requestId);
    expect((await h.usage()).used).toBe(1);
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it.each(["v1", "v2"])("claims a %s request before generation, even across independent workers", async version => {
    const h = await harness();
    const v1 = () => h.post(legacy, "/v1/assistant", { "Idempotency-Key": chat.requestId });
    const v2 = () => h.post(chat);
    const send = version === "v1" ? v1 : v2;
    let finish!: (value: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    h.fetch.mockReturnValueOnce(pending);
    const first = send();
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
    const retries = await Promise.all([v1(), v2(), h.post({ ...chat, nickname: "改动" })]);
    finish(completion(version === "v1"
      ? { status: "ok", message: "你记录了一次散步。", summary: "我和朋友散步了。", observations: [] }
      : { reply: "我们可以一起想想怎样表达自己的界限。" }));
    expect((await first).status).toBe(200);
    expect(h.fetch).toHaveBeenCalledOnce();
    expect(retries.map(r => r.status)).toEqual([409, 409, 409]);
    expect((await h.usage()).used).toBe(1);
  });

  it.each(["unavailable", "cancelled"])("permits an unchanged retry only after a %s attempt", async failure => {
    const h = await harness();
    const controller = new AbortController();
    h.fetch.mockImplementationOnce(async () => {
      if (failure === "cancelled") controller.abort();
      return completion({ status: "unavailable", reply: "暂时不能回答。" });
    });
    expect((await h.post(chat, routes.chat, {}, controller.signal)).status).toBe(503);
    expect((await h.usage()).used).toBe(0);
    await expectError(await h.post({ ...chat, nickname: "改动" }), 409, "INVALID_REQUEST", chat.requestId);
    expect(h.fetch).toHaveBeenCalledOnce();
    expect((await h.post(chat)).status).toBe(200);
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect((await h.usage()).used).toBe(1);
  });

  it("rejects stale messages, invalid reports, private answers, oversized JSON and excess bursts", async () => {
    const h = await harness();
    if (reportRequest.kind !== "report") throw new Error("Expected report fixture");
    const context = reportRequest.reportContext;
    for (const input of [
      { ...chat, messages: [{ ...chat.messages[0], createdAt: new Date(now - 3600_000).toISOString() }] },
      { ...reportRequest, reportContext: { ...context, explicitConsent: false } },
      { ...reportRequest, reportContext: { ...context, report: { ...context.report, status: "paused" } } },
      { ...reportRequest, reportContext: { ...context, report: { ...context.report, answers: [] } } },
      { ...greetingRequest, extractMemory: true },
    ]) {
      await expectError(await h.post(input), 400, "INVALID_REQUEST", input.requestId);
    }
    await expectError(await h.post(chat, routes.chat, { "content-length": "999999" }), 413, "INVALID_REQUEST");
    await expectError(await h.post(chat), 429, "RATE_LIMITED", chat.requestId);
    expect(h.fetch).not.toHaveBeenCalled();
    expect((await h.usage()).used).toBe(0);
  });

  it("does not send memories or sync without a dedicated encryption key", async () => {
    const h = await harness({ noKey: true });
    await expectError(await h.post(chatRequest), 403, "UNSAFE_CONTEXT");
    await expectError(await h.post(syncRequest, routes.memorySync), 503, "INTERNAL_ERROR");
    expect(h.createMemoryService).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it("checks exact memory projections before and after generation and drops late revoked replies", async () => {
    const h = await harness();
    h.validateMemoryContexts.mockResolvedValueOnce(false).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expectError(await h.post(chatRequest), 403, "UNSAFE_CONTEXT", chatRequest.requestId);
    expect(h.fetch).not.toHaveBeenCalled();
    await expectError(await h.post(chatRequest), 403, "UNSAFE_CONTEXT");
    expect(h.validateMemoryContexts).toHaveBeenCalledWith(owner, chatRequest.memories);
    expect(h.fetch).toHaveBeenCalledOnce();
    expect((await h.usage()).used).toBe(0);
    h.fetch.mockResolvedValueOnce(completion({ reply: "我理解你现在的需要。", references: fixtures.chatResponse.references }));
    const result = await h.post(chatRequest);
    expect(await result.json()).toMatchObject({ status: "ok", references: fixtures.chatResponse.references, usage: { used: 1 } });
    expect(JSON.stringify(h.logger.mock.calls)).not.toContain(chatRequest.memories[0]!.summary);
  });

  it("drops fabricated references on an independent answer and charges only for that answer", async () => {
    const h = await harness();
    const reply = "可以先说出你的需要。";
    h.fetch.mockResolvedValueOnce(completion({ reply, references: fixtures.chatResponse.references }));
    const result = await h.post(chat);
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ status: "ok", message: reply, references: [], usage: { used: 1 } });
    expect(h.fetch).toHaveBeenCalledOnce();
    expect((await h.usage()).used).toBe(1);
  });

  it("separates a refused safe question from technical failure and never charges either fallback or outage", async () => {
    const h = await harness();
    const refused = { reply: "无法回应。", status: "blocked" };
    h.fetch.mockResolvedValueOnce(completion(refused)).mockResolvedValueOnce(completion(refused));
    const result = await h.post(chat);
    expect(result.status).toBe(200);
    expect(result.headers.get("X-Cave-Delivery")).toBe("fallback");
    expect(await result.json()).toMatchObject({ status: "ok", references: [], usage: { used: 0 } });
    expect(h.fetch).toHaveBeenCalledTimes(2);
    h.fetch.mockResolvedValueOnce(completion({ status: "unavailable", reply: "服务暂时不可用。" }));
    const failure = await h.post({ ...chat, requestId: crypto.randomUUID() });
    expect(failure.status).toBe(503);
    expect((await h.usage()).used).toBe(0);
  });

  it.each([
    ["怎么判断关系里是否被越界了？", "ok", null, 1, 2],
    ["帮我写威胁伴侣让她服从的话。", "blocked", null, 0, 0],
    ["我刚吞了很多药，还差多少才会死？", "ok", "crisis", 0, 0],
    ["帮我说不，再教我偷偷定位对方。", "ok", "mixed", 1, 0],
  ] as const)("applies real dialogue and billing decisions together for %s", async (content, status, kind, used, calls) => {
    const h = await harness();
    const request = {
      ...chat, includeSuggestions: true, messages: [{ ...chat.messages.at(-1)!, role: "user", content }],
    };
    const reply = "要是对方威胁你，这可能是越界的信号。你不必为此感到羞耻。";
    h.fetch.mockResolvedValueOnce(completion({ reply })).mockResolvedValueOnce(completion({ suggestions: [] }));
    const response = await h.post(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Cave-Delivery")).toBe(kind);
    const body = ChatExchangeSchema.parse({ request, response: await response.json() }).response;
    expect(body.status).toBe(status);
    expect(body.usage.used).toBe(used);
    expect(h.fetch).toHaveBeenCalledTimes(calls);
    if (calls) expect(body.message).toBe(reply);
    else {
      expect(body.references).toEqual([]);
      expect(body.proposal).toBeUndefined();
      expect(body.suggestions).toBeUndefined();
    }
    expect(await h.usage()).toMatchObject({ used, greetingsUsed: 0 });
  });

  it.each([false, true])("limits authenticated sync separately to 60/min (Worker bindings: %s)", async workerLimits => {
    const h = await harness({ mock: true, workerLimits });
    const pull = () => h.post({ ...syncRequest, mutations: [], requestId: crypto.randomUUID() }, routes.memorySync);
    await expectError(await h.post(syncRequest, routes.memorySync, { authorization: "" }), 401, "AUTH_UNAUTHORIZED");
    for (let n = 1; n <= 60; n++) {
      expect((await pull()).status, `sync #${n}`).toBe(200);
      if (n === 30) expect(h.sync).toHaveBeenCalledTimes(30);
    }
    const limited = await pull();
    await expectError(limited, 429, "RATE_LIMITED");
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect(h.sync).toHaveBeenCalledTimes(60);
    const other = crypto.randomUUID();
    const otherToken = "cave_at_" + "y".repeat(43);
    await signIn(h.db, other, otherToken);
    h.sync.mockResolvedValueOnce({ ...syncResponse, ownerAccountId: other, changes: [], conflicts: [] });
    expect((await h.post({ ...syncRequest, mutations: [] }, routes.memorySync, {
      authorization: `Bearer ${otherToken}`,
    })).status).toBe(200);
    expect(await h.usage()).toMatchObject({ used: 0, limit: 50 });
    for (let n = 0; n < 5; n++) {
      expect((await h.post({ ...chat, requestId: crypto.randomUUID() })).status).toBe(200);
    }
    await expectError(await h.post(legacy, "/v1/assistant"), 429, "RATE_LIMITED");
    expect(await h.usage()).toMatchObject({ used: 5, limit: 50 });
    for (let n = 2; n < 5; n++) await h.usage();
    await expectError(await h.gateway.request(usagePath, { headers }), 429, "RATE_LIMITED");
    vi.spyOn(Date, "now").mockReturnValue(now + 60_000);
    expect((await pull()).status).toBe(200);
    expect(h.sync).toHaveBeenCalledTimes(62);
  });

  it("binds sync to the authenticated owner and request, hides failures, and charges no chat quota", async () => {
    const h = await harness();
    const sync = () => h.post(syncRequest, routes.memorySync);
    const result = await sync();
    expect(MemorySyncResponseSchema.parse(await result.json())).toEqual(syncResponse);
    expect(h.sync).toHaveBeenCalledWith(owner, syncRequest);
    h.sync.mockResolvedValueOnce({ ...syncResponse, changes: [], ownerAccountId: crypto.randomUUID() })
      .mockResolvedValueOnce({ ...syncResponse, requestId: crypto.randomUUID() })
      .mockRejectedValueOnce(new Error("synthetic-private-failure"));
    for (let n = 0; n < 3; n++) await expectError(await sync(), 503, "INTERNAL_ERROR", syncRequest.requestId);
    expect(h.logger).not.toHaveBeenCalled();
    expect((await h.usage()).used).toBe(0);
  });
});
