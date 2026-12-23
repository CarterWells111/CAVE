import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { URL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryService } from "./index";

function localD1(sqlite) {
  return {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        bind(...params) {
          return {
            all: async () => ({ results: statement.all(...params) }),
            run: () => ({ meta: statement.run(...params) }),
          };
        },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const owner = randomUUID();
const other = randomUUID();
const id = randomUUID();
const draft = {
  title: "测试标题", summary: "测试内容", people: ["甲"], category: "experiences",
  timeline: [{ id: randomUUID(), date: "2026-10-05", content: "一次合成事件" }],
};
const create = { id, kind: "create", baseVersion: 0, draft, aiEnabled: true };
const update = { id, kind: "update", baseVersion: 1, draft: { ...draft, title: "用户修改" } };
const revoke = { id, kind: "set-access", baseVersion: 1, aiEnabled: false };
const remove = { id, kind: "delete", baseVersion: 1 };
const context = {
  id, title: draft.title, summary: draft.summary, category: draft.category, people: draft.people,
  version: 1, aiEnabled: true,
};
function request(mutations = [], cursor = null) {
  return { contractVersion: "2", requestId: randomUUID(), mutations, cursor };
}

describe("memory sync against SQLite migrations", () => {
  let sqlite, service;
  const sync = (...mutations) => service.sync(owner, request(mutations));
  beforeEach(() => {
    sqlite = new DatabaseSync(":memory:");
    for (const name of ["0001_auth", "0106_memories"]) {
      sqlite.exec(readFileSync(new URL(`../../migrations/${name}.sql`, import.meta.url), "utf8"));
    }
    for (const account of [owner, other]) {
      sqlite.prepare("INSERT INTO auth_accounts VALUES (?, ?, 1, ?)").run(account, randomUUID(), "2026-10-01");
    }
    service = createMemoryService(localD1(sqlite), randomBytes(32).toString("hex"));
  });
  afterEach(() => sqlite.close());

  it("binds ciphertext to account and record, and cascades account deletion", async () => {
    await sync(create);
    expect((await service.sync(other, request())).changes).toEqual([]);
    await service.sync(other, request([{ ...create, aiEnabled: false }]));
    const rows = sqlite.prepare("SELECT * FROM memory_cards").all();
    expect(JSON.stringify(rows)).not.toContain(draft.title);
    expect(JSON.stringify(rows)).not.toContain(draft.timeline[0].content);
    sqlite.prepare("UPDATE memory_cards SET sealed = ? WHERE account_id = ?")
      .run(rows.find(row => row.account_id === owner).sealed, other);
    expect(await service.validateMemoryContexts(other, [context])).toBe(false);
    await expect(service.sync(other, request())).rejects.toThrow("memory-sync-failed");
    sqlite.prepare("DELETE FROM auth_accounts WHERE id = ?").run(owner);
    expect(sqlite.prepare("SELECT count(*) AS n FROM memory_sync_receipts WHERE account_id = ?").get(owner).n).toBe(0);
    expect(await service.validateMemoryContexts(owner, [context])).toBe(false);
    await expect(sync(create)).rejects.toThrow("memory-sync-failed");
    expect(sqlite.prepare("SELECT account_id FROM memory_cards").all()).toEqual([{ account_id: other }]);
  });

  it("atomically binds each account request to a single payload, including empty pulls", async () => {
    const original = request([create]);
    const changed = { ...original, mutations: [{ ...create, id: randomUUID() }] };
    const race = await Promise.allSettled([original, changed].map(value => service.sync(owner, value)));
    expect(race.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect((await sync()).changes).toHaveLength(1);
    await expect(service.sync(owner, { ...original, mutations: [] })).rejects.toThrow("memory-sync-failed");
    expect((await service.sync(other, original)).changes).toHaveLength(1);
    const read = request();
    await service.sync(owner, read);
    await expect(service.sync(owner, { ...read, cursor: "0" })).rejects.toThrow("memory-sync-failed");
    const receipts = sqlite.prepare("SELECT * FROM memory_sync_receipts").all();
    expect(JSON.stringify(receipts)).not.toContain(draft.title);
  });

  it("never reapplies old grants or revocations on replay, and exposes only the latest record", async () => {
    const original = request([create]);
    const disable = request([revoke]);
    const enable = request([{ ...revoke, aiEnabled: true, baseVersion: 2 }]);
    const results = await Promise.all([original, original].map(value => service.sync(owner, value)));
    expect(results[0]).toEqual(results[1]);
    expect(results[0].changes[0].version).toBe(1);
    await service.sync(owner, disable);
    await service.sync(owner, enable);
    const repeated = await service.sync(owner, disable);
    expect(repeated.conflicts[0].current).toMatchObject({ aiEnabled: true, version: 3 });
    await sync({ ...revoke, baseVersion: 3 });
    expect((await service.sync(owner, enable)).conflicts[0].reason).toBe("access-revoked");
    await sync(remove);
    const response = await service.sync(owner, original);
    expect(response.conflicts[0].reason).toBe("deleted");
    expect(JSON.stringify(response)).not.toContain(draft.title);
  });

  it("fails closed for unknown, disabled, stale, forged or duplicate AI context", async () => {
    await sync(create);
    expect(await service.validateMemoryContexts(owner, [context])).toBe(true);
    expect(await service.validateMemoryContexts(other, [context])).toBe(false);
    for (const change of [
      { title: "伪造" }, { summary: "伪造" }, { category: "growth" }, { people: [] },
      { version: 2 }, { id: randomUUID() }, { rawHistory: "不应传入" }, { title: " 测试标题 " },
    ]) {
      expect(await service.validateMemoryContexts(owner, [{ ...context, ...change }])).toBe(false);
    }
    expect(await service.validateMemoryContexts(owner, [context, { ...context, id: id.toUpperCase() }])).toBe(false);
    await sync(revoke);
    expect(await service.validateMemoryContexts(owner, [{ ...context, version: 2 }])).toBe(false);
    await sync(remove);
    expect(await service.validateMemoryContexts(owner, [{ ...context, version: 3 }])).toBe(false);
  });

  it("acknowledges retries, blocks stale grants and preserves manual edits without enabling AI", async () => {
    const first = request([{ ...create, id: id.toUpperCase() }]);
    const response = await service.sync(owner, first);
    expect(await service.sync(owner, first)).toEqual(response);
    expect((await sync(create)).conflicts).toMatchObject([{ reason: "version", current: { id, version: 1 } }]);
    const edit = request([update]);
    const edited = await service.sync(owner, edit);
    expect(await service.sync(owner, edit)).toEqual(edited);
    expect((await sync(update)).conflicts).toMatchObject([{ reason: "version", current: { version: 2 } }]);
    const disable = request([revoke]);
    const disabled = await service.sync(owner, disable);
    expect(disabled.changes).toEqual([]);
    expect(disabled.conflicts).toMatchObject([{
      reason: "access-revoked", current: { version: 3, title: update.draft.title, aiEnabled: false },
    }]);
    expect(await service.sync(owner, disable)).toEqual(disabled);
    expect((await sync()).changes).toEqual([disabled.conflicts[0].current]);
    expect((await sync({ ...revoke, aiEnabled: true })).conflicts[0].reason).toBe("access-revoked");
    const manual = await sync({ ...update, baseVersion: 3, draft });
    expect(manual.changes[0]).toMatchObject({ version: 4, aiEnabled: false, title: draft.title });
    expect((await sync({ ...revoke, baseVersion: 4, aiEnabled: true })).changes[0].aiEnabled).toBe(true);
    expect((await sync({ ...revoke, baseVersion: 8 })).conflicts[0].current.aiEnabled).toBe(false);
  });

  it("signals a conflicting base for a second device's identical revoke and protects intervening edits", async () => {
    await sync(create);
    const disable = request([revoke]);
    const disabled = await service.sync(owner, disable);
    expect(disabled.changes).toMatchObject([{ version: 2, aiEnabled: false }]);
    expect(await service.sync(owner, disable)).toEqual(disabled);
    const independent = request([revoke]);
    const blocked = await service.sync(owner, independent);
    expect(blocked.changes).toEqual([]);
    expect(blocked.conflicts).toEqual([{ id, reason: "access-revoked", current: disabled.changes[0] }]);
    expect(await service.sync(owner, independent)).toEqual(blocked);
    const edited = await sync({ ...update, baseVersion: 2 });
    expect(edited.changes).toMatchObject([{ version: 3, aiEnabled: false, title: update.draft.title }]);
    const redundant = await sync({ ...revoke, baseVersion: 2 });
    expect(redundant.changes).toEqual([]);
    expect(redundant.conflicts).toEqual([{ id, reason: "access-revoked", current: edited.changes[0] }]);
    expect((await sync()).changes).toEqual(edited.changes);
  });

  it("resolves simultaneous editors, revocation and deletion with SQL version checks", async () => {
    await sync(create);
    const editors = await Promise.all([sync(update), sync({ ...update, draft: { ...draft, title: "另一端" } })]);
    expect(editors.flatMap(result => result.conflicts)).toMatchObject([{ reason: "version" }]);
    await Promise.all([sync(revoke), sync({ ...update, baseVersion: 2 })]);
    const [current] = (await sync()).changes;
    expect(current.aiEnabled).toBe(false);
    await Promise.all([sync(remove), sync({ ...revoke, baseVersion: current.version, aiEnabled: true })]);
    const [deleted] = (await sync()).changes;
    expect(deleted.deletedAt).toBeDefined();
    expect(deleted).not.toHaveProperty("summary");
    expect((await sync(remove)).changes).toEqual([deleted]);
    for (const mutation of [create, update, revoke]) {
      expect((await sync(mutation)).conflicts).toEqual([{ id, reason: "deleted", current: deleted }]);
    }
  });

  it("handles out-of-order offline deletion and rejects owner/payload injection before writes", async () => {
    await expect(sync(revoke)).rejects.toThrow("memory-sync-failed");
    await expect(sync({ ...create, ownerAccountId: other })).rejects.toThrow("memory-sync-failed");
    await expect(sync({ ...create, draft: { ...draft, history: "不应保存" } })).rejects.toThrow("memory-sync-failed");
    await expect(service.sync(owner, request([create], "-1"))).rejects.toThrow("memory-sync-failed");
    expect((await sync()).changes).toEqual([]);
    const [marker] = (await sync({ ...remove, baseVersion: 10 })).changes;
    expect(marker.version).toEqual(1);
    expect((await sync(create)).conflicts[0].reason).toBe("deleted");
  });

  it("does not skip unseen records on push and pages a maximally long timeline", async () => {
    const large = { ...draft, timeline: Array.from({ length: 200 }, () => ({
      id: randomUUID(), date: "2026-10-05", content: "合".repeat(1000),
    })) };
    await sync({ ...create, draft: large });
    const secondId = randomUUID();
    const pushed = await sync({ ...create, id: secondId });
    expect(pushed.cursor).toEqual("0");
    const page = await service.sync(owner, request([], pushed.cursor));
    expect(page.hasMore).toBe(true);
    expect(page.changes[0].timeline).toEqual(large.timeline);
    const next = await service.sync(owner, request([], page.cursor));
    expect(next.changes.map(value => value.id)).toEqual([secondId]);
    expect(next.hasMore).toBe(false);
    await sync(remove);
    const last = await service.sync(owner, request([], next.cursor));
    expect(last.changes).toMatchObject([{ id, version: 2 }]);
    expect(last.changes[0]).toHaveProperty("deletedAt");
  });

  it("handles mixed push outcomes and enforces the 100-record pull cap", async () => {
    await sync(create);
    const mixed = await sync({ ...create, aiEnabled: false }, { ...create, id: randomUUID() });
    expect(mixed.changes).toHaveLength(1);
    expect(mixed.conflicts).toMatchObject([{ id, reason: "version" }]);
    for (let i = 0; i < 2; i++) {
      await sync(...Array.from({ length: 50 }, () => ({ ...create, id: randomUUID() })));
    }
    const first = await sync();
    expect(first.changes).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    const rest = await service.sync(owner, request([], first.cursor));
    expect(rest.changes).toHaveLength(2);
    expect(rest.hasMore).toBe(false);
  });
});
