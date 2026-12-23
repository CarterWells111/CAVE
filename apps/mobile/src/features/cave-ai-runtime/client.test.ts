import type { ChatRequest, ChatResponse, MemoryContext } from "@cave/contracts/v2";
import { caveV2Examples } from "@cave/contracts/v2/examples";
import { createCaveClient } from "./client";

jest.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-000000000001" }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const envelope = { contractVersion: "2", requestId: id(1) } as const;
const sessionId = id(2);
const memory: MemoryContext = {
  id: id(3), version: 1, aiEnabled: true, category: "growth", title: "学习", summary: "适应新环境", people: [],
};
const request: ChatRequest = {
  ...envelope, kind: "chat", sessionId, consent: true, timeZone: "Asia/Shanghai", memories: [memory],
  messages: [{ id: id(4), sessionId, role: "user", createdAt: "2026-07-01T11:00:00Z", content: "我有些紧张。" }],
};
const usage = {
  timeZone: request.timeZone, localDate: "2026-07-01", measuredAt: "2026-07-01T11:00:01Z",
  resetsAt: "2026-07-01T16:00:00Z", limit: 50, used: 2, greetingLimit: 2, greetingsUsed: 0, lastGreetingAt: null,
} as const;
const result: ChatResponse = { ...envelope, sessionId, message: "想聊聊吗？", references: [], usage, status: "ok" };
const reply = (body: unknown, status = 200) => ({
  ok: status === 200, status, text: async () => JSON.stringify(body),
}) as Response;
const settings = { baseUrl: "https://gateway.example/", getAccessToken: async () => "synthetic-session" };
const signal = () => new AbortController().signal;
const fixture = (data: unknown, status?: number) => createCaveClient({
  ...settings, fetch: async () => reply(data, status),
});

test("retries with the same ID, re-checks access after authentication and sends only the latest memories", async () => {
  const events: string[] = [];
  const fetch = jest.fn<Promise<Response>, Parameters<typeof globalThis.fetch>>(async () => {
    events.push("fetch");
    if (events.length === 3) throw new Error("sensitive transport details");
    return reply(result);
  });
  const client = createCaveClient({
    ...settings, fetch, getAccessToken: async () => { events.push("auth"); return "synthetic-session"; },
  });
  const send = () => client.send(request, signal(), async () => {
    events.push("refresh");
    return [];
  });
  await expect(send()).rejects.toMatchObject({ code: "network", message: "network" });
  await expect(send()).resolves.toEqual(result);
  expect(events).toEqual(["auth", "refresh", "fetch", "auth", "refresh", "fetch"]);
  for (const [url, init] of fetch.mock.calls) {
    expect(url).toBe("https://gateway.example/v2/assistant");
    expect(init).toMatchObject({ method: "POST", cache: "no-store", headers: { Authorization: "Bearer synthetic-session" } });
    expect(JSON.parse(String(init?.body))).toEqual({ ...request, memories: [] });
  }
});

test("rejects private inputs, non-IANA dates, unapproved URL schemes and stale refresh data before fetch", async () => {
  const fetch = jest.fn(async () => reply(result));
  const client = createCaveClient({ ...settings, fetch });
  const invalid = { ...request, ownAnswers: ["private"] };
  await expect(client.send(invalid, signal())).rejects.toMatchObject({ code: "invalid-input" });
  await expect(client.usage("+08:00", signal())).rejects.toMatchObject({ code: "invalid-input" });
  await expect(client.send(request, signal(), async () => [memory, memory])).rejects.toMatchObject({ code: "invalid-input" });
  const insecure = createCaveClient({ ...settings, fetch, baseUrl: "http://gateway.example" });
  await expect(insecure.send(request, signal())).rejects.toMatchObject({ code: "configuration" });
  expect(fetch).not.toHaveBeenCalled();
});

test("validates the actual sent exchange before exposing replies, references or proposals", async () => {
  const references = [{ id: memory.id, version: 1 }];
  await expect(fixture({ ...result, references }).send(request, signal())).resolves.toMatchObject({ references });
  await expect(fixture({ ...result, references }).send(request, signal(), async () => []))
    .rejects.toMatchObject({ code: "invalid-response" });
  for (const patch of [
    { requestId: id(5) }, { sessionId: id(6) }, { usage: { ...usage, timeZone: "Unknown/Zone" } },
    { references: [{ id: memory.id, version: 2 }] },
  ]) {
    await expect(fixture({ ...result, ...patch }).send(request, signal())).rejects.toMatchObject({ code: "invalid-response" });
  }
});

test("keeps greetings context-free and rejects report extraction or private fields before transport", async () => {
  const { reportRequest, greetingRequest } = caveV2Examples;
  const refresh = jest.fn(async () => [memory]);
  const fetch = jest.fn<Promise<Response>, Parameters<typeof globalThis.fetch>>(async () =>
    reply({ ...result, requestId: greetingRequest.requestId, sessionId: greetingRequest.sessionId }));
  const client = createCaveClient({ ...settings, fetch });
  await client.send(greetingRequest, signal(), refresh);
  expect(refresh).not.toHaveBeenCalled();
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual(greetingRequest);
  for (const patch of [{ extractMemory: true }, { ownAnswers: ["private"] }]) {
    await expect(client.send({ ...reportRequest, ...patch }, signal())).rejects.toMatchObject({ code: "invalid-input" });
  }
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("sends the local zone and requires an echoed ID, accepting the account's effective time zone", async () => {
  const fetch = jest.fn(async () => reply({ ...envelope, usage }));
  await expect(createCaveClient({ ...settings, fetch }).usage("Asia/Taipei", signal())).resolves.toEqual(usage);
  expect(fetch).toHaveBeenCalledWith(`https://gateway.example/v2/assistant/usage?timeZone=Asia%2FTaipei&contractVersion=2&requestId=${id(1)}`,
    expect.objectContaining({ method: "GET", cache: "no-store", headers: expect.objectContaining({ Authorization: "Bearer synthetic-session" }) }));
  for (const data of [usage, { ...envelope, usage, requestId: id(8) }, { ...envelope, usage, contractVersion: "1" }]) {
    await expect(fixture(data).usage(request.timeZone, signal())).rejects.toMatchObject({ code: "invalid-response" });
  }
});

test("distinguishes a shared quota from throttling and never surfaces server details", async () => {
  const quota = { ...result, status: "quota-exceeded", usage: { ...usage, used: 50 } };
  await expect(fixture(quota, 429).send(request, signal())).resolves.toEqual(quota);
  for (const [status, code] of [
    [400, "invalid-input"], [401, "unauthorized"], [429, "rate-limit"],
    [500, "unavailable"], [503, "unavailable"], [504, "timeout"],
  ] as const) {
    await expect(fixture({ error: "sensitive" }, status).send(request, signal())).rejects.toMatchObject({ code, message: code });
  }
});

test("maps v2 duplicate and revoked-context errors without exposing the server envelope", async () => {
  for (const [status, code, expected] of [
    [409, "INVALID_REQUEST", "already-submitted"],
    [403, "UNSAFE_CONTEXT", "unsafe-context"],
    [403, "AUTH_UNAUTHORIZED", "unauthorized"],
  ] as const) {
    const body = {
      contractVersion: "1", requestId: request.requestId, code,
      messageKey: code === "AUTH_UNAUTHORIZED" ? "auth.unauthorized" : `gateway.${code.toLowerCase()}`,
    };
    await expect(fixture(body, status).send(request, signal())).rejects.toMatchObject({ code: expected, message: expected });
  }
});

test("does not send after revocation interrupted the refresh, even if storage resolves later", async () => {
  const fetch = jest.fn(async () => reply(result));
  const client = createCaveClient({ ...settings, fetch });
  const controller = new AbortController();
  await expect(client.send(request, controller.signal, async () => {
    controller.abort();
    return [memory];
  })).rejects.toMatchObject({ code: "cancelled" });
  expect(fetch).not.toHaveBeenCalled();
});

test("settles on cancellation and timeout even when the underlying token or fetch operation hangs", async () => {
  const controller = new AbortController();
  const pending = createCaveClient({ ...settings, getAccessToken: () => new Promise<string>(() => {}) })
    .usage("UTC", controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ code: "cancelled" });
  const stalled = createCaveClient({ ...settings, timeoutMs: 5, fetch: () => new Promise<Response>(() => {}) });
  await expect(stalled.send(request, signal())).rejects.toMatchObject({ code: "timeout" });
});

test("discards only broken or unrequested additions, keeping a validated reply", async () => {
  const suggestions = ["先说说自己的想法", "该怎么开口？", "可以先暂停吗？"];
  const proposal = {
    kind: "update", id: memory.id, baseVersion: 1, summary: "学习", entry: { id: id(7), date: "2026-07-01", content: "新变化" },
  };
  const full = { ...request, includeSuggestions: true, extractMemory: true };
  await expect(fixture({ ...result, suggestions, proposal }).send(request, signal())).resolves.toEqual(result);
  await expect(fixture({ ...result, suggestions, proposal: { ...proposal, baseVersion: 2 } }).send(full, signal()))
    .resolves.toEqual({ ...result, suggestions });
  for (const count of [1, 2]) {
    const partial = { ...result, suggestions: suggestions.slice(0, count), proposal };
    await expect(fixture(partial).send(full, signal())).resolves.toEqual(partial);
  }
  await expect(fixture({ ...result, suggestions: [""], proposal }).send(full, signal()))
    .resolves.toEqual({ ...result, proposal });
  await expect(fixture({ ...result, deliveryKind: "fallback" }).send(full, signal()))
    .rejects.toMatchObject({ code: "invalid-response" });
});

test("distinguishes rejected credentials from connectivity problems before sending", async () => {
  const fetch = jest.fn(async () => reply(result));
  const client = createCaveClient({ ...settings, fetch, getAccessToken: async () => {
    throw Object.assign(new Error("private"), { code: "AUTH_UNAUTHORIZED" });
  } });
  await expect(client.send(request, signal())).rejects.toMatchObject({ code: "unauthorized" });
  expect(fetch).not.toHaveBeenCalled();
});
