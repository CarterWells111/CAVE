import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { ChatResponseSchema, MemorySyncResponseSchema, CAVE_V2_ROUTES } from "@cave/contracts/v2";
import { caveV2Examples as examples } from "@cave/contracts/v2/examples";
import { expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { digestOpaqueToken } from "../src/auth/crypto";
import { InMemoryRateLimitStore } from "../src/security/rate-limit";
import { caveD1 } from "./cave-d1";

// Only the model transport is faked. Exercise the default application bindings,
// SQLite migrations, authenticated HTTP boundaries and normal service selection.
it("charges report analysis, limits recall to current grants and keeps the transcript out of sync", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(examples.usage.measuredAt));
    for (const name of ["0001_auth", "0003_assistant_usage", "0106_memories", "0109_cave_usage"]) {
      db.exec(readFileSync(new URL("../migrations/" + name + ".sql", import.meta.url), "utf8"));
    }
    const owner = examples.syncResponse.ownerAccountId;
    const token = "cave_at_" + "z".repeat(43);
    db.prepare("INSERT INTO auth_accounts VALUES (?, 'test', 1, '2026-01-01')").run(owner);
    db.prepare(`INSERT INTO auth_sessions (id, account_id, access_digest, access_expires_at, refresh_digest,
      refresh_expires_at, created_at, last_seen_at) VALUES ('test', ?, ?, '2099-01-01','test',
        '2099-01-01','2026-01-01','2026-01-01')`).run(owner, await digestOpaqueToken(token));

    const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{
      message: { content: JSON.stringify({
        reply: "可以先说说你最在意的感受。", references: [],
        // Even if the model emits a proposal for a report, the app must not receive it.
        proposal: examples.chatResponse.proposal,
      }) },
    }] }), { headers: { "content-type": "application/json" } }));
    const app = createApp({
      AUTH_DB: caveD1(db), MODEL_MODE: "live", MODEL_NAME: "synthetic",
      MODEL_BASE_URL: "https://test.invalid", MODEL_API_KEY: "test",
      POLICY_VERSION: "p", PROMPT_VERSION: "p", MEMORY_ENCRYPTION_KEY_V1: "34".repeat(32),
    }, { fetch, rateLimitStore: new InMemoryRateLimitStore() });
    const post = (url: string, data: unknown) => app.request(url, {
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      method: "POST", body: JSON.stringify(data),
    });
    const { chat, memorySync } = CAVE_V2_ROUTES;
    const report = await post(chat, { ...examples.reportRequest, memories: [] });
    const analysis = ChatResponseSchema.parse(await report.json());
    expect(analysis.status).toBe("ok");
    expect(analysis.proposal).toBeUndefined();
    expect(analysis.usage.used).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM memory_cards").get()?.n).toBe(0);

    const create = await post(memorySync, examples.syncRequest);
    const saved = MemorySyncResponseSchema.parse(await create.json());
    const first = examples.chatRequest.memories[0]!;
    expect(saved.changes[0]).toMatchObject({ id: first.id, aiEnabled: true });
    const reply = await post(chat, examples.chatRequest);
    const checked = ChatResponseSchema.parse(await reply.json());
    expect(checked).toMatchObject({ status: "ok", usage: { used: 2 },
      proposal: { kind: "update", id: first.id, baseVersion: first.version } });
    if (checked.proposal?.kind === "update" && examples.chatResponse.proposal?.kind === "update") {
      expect(checked.proposal.entry.id).not.toBe(examples.chatResponse.proposal.entry.id);
    }
    const revoke = await post(memorySync, {
      ...examples.syncRequest, requestId: crypto.randomUUID(),
      mutations: [{ kind: "set-access", id: first.id, baseVersion: 1, aiEnabled: false }],
    });
    expect(MemorySyncResponseSchema.parse(await revoke.json()).changes[0]).toMatchObject({ aiEnabled: false });
    const blocked = await post(chat, { ...examples.chatRequest, requestId: crypto.randomUUID() });
    expect(blocked.ok).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(db.prepare("SELECT * FROM memory_cards").all())).not.toContain(first.summary);
    const pull = await post(memorySync, { ...examples.syncRequest, requestId: crypto.randomUUID(), mutations: [] });
    const synced = MemorySyncResponseSchema.parse(await pull.json());
    expect(synced.changes).toHaveLength(1);
    expect(JSON.stringify(synced)).not.toContain(examples.chatRequest.messages[0]!.content);
    expect(JSON.stringify(synced)).not.toContain(analysis.message);
  } finally {
    vi.restoreAllMocks();
    db.close();
  }
});
