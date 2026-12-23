import { describe, expect, it } from "vitest";
import {
  MEMORY_CATEGORY_LABELS, MemoryCardSchema, MemoryCategorySchema, MemoryConflictSchema,
  MemoryContextSchema, MemoryDraftSchema, MemoryFilterSchema, MemoryMutationSchema,
  MemoryProposalSchema, MemoryReferenceSchema, MemorySyncRequestSchema, MemorySyncResponseSchema,
  MemoryTombstoneSchema, type MemoryCard, type MemorySyncResponse,
} from "./memory";

const ownerAccountId = "11111111-1111-4111-8111-111111111111";
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const envelope = { contractVersion: "2", requestId: "22222222-2222-4222-8222-222222222222" } as const;
const entry = { id: "33333333-3333-4333-8333-333333333333", date: "2024-02-29", content: "决定试试陶艺课。" };
const overview = { title: "第一次做陶器", summary: "和小河约好周六去上课。", category: "experiences" as const, people: ["小河"] };
const draft = { ...overview, timeline: [entry] };
const card: MemoryCard = {
  ...draft, id, ownerAccountId, version: 2, aiEnabled: true,
  createdAt: "2024-02-29T10:00:00+08:00", updatedAt: "2024-02-29T03:00:00Z",
};
const tombstone = { id, ownerAccountId, version: 3, deletedAt: "2024-03-01T02:00:00Z" };
const page: MemorySyncResponse = { ...envelope, ownerAccountId, cursor: "next", hasMore: true, changes: [card], conflicts: [] };

describe("event memories", () => {
  it("includes 全部 only in the seven UI filters", () => {
    expect(MemoryFilterSchema.options.map(key => MEMORY_CATEGORY_LABELS[key])).toEqual([
      "全部", "关于我", "身体与感受", "关系", "边界与偏好", "经历", "情绪与成长",
    ]);
    expect(MemoryCategorySchema.options).toHaveLength(6);
    expect(MemoryDraftSchema.safeParse({ ...draft, category: "all" }).success).toBe(false);
  });

  it("checks event dates, update order, people and bounded content", () => {
    expect(MemoryCardSchema.parse(card)).toEqual(card);
    expect(MemoryDraftSchema.parse({ ...draft, people: [] }).people).toEqual([]);
    for (const invalid of [
      { version: 0 }, { version: 1.5 }, { updatedAt: "2024-02-29T01:59:59Z" }, { summary: "  " },
      { timeline: [] }, { timeline: [entry, entry] }, { timeline: [{ ...entry, date: "2023-02-29" }] },
      { timeline: [{ ...entry, content: "文".repeat(1001) }] }, { people: ["小河", " 小河 "] },
    ]) expect(MemoryCardSchema.safeParse({ ...card, ...invalid }).success).toBe(false);
  });

  it("allows only a filtered, enabled overview or a minimal reference", () => {
    const ref = { id, version: 2 };
    const context = { ...ref, ...overview, aiEnabled: true };
    expect(MemoryReferenceSchema.parse(ref)).toEqual(ref);
    expect(MemoryContextSchema.parse(context)).toEqual(context);
    expect(MemoryReferenceSchema.safeParse(context).success).toBe(false);
    for (const invalid of [card, tombstone, { ...context, aiEnabled: false }, { ...context, history: [] }])
      expect(MemoryContextSchema.safeParse(invalid).success).toBe(false);
  });

  it("permits proposals for new events or appending changes, never access changes or deletion", () => {
    const update = { kind: "update", id, baseVersion: 2, summary: "已经开始上课。", entry };
    expect(MemoryProposalSchema.parse({ kind: "create", draft })).toEqual({ kind: "create", draft });
    expect(MemoryProposalSchema.parse(update)).toEqual(update);
    for (const invalid of [{ ...update, aiEnabled: true }, { ...update, draft }, { kind: "delete", id, baseVersion: 2 }])
      expect(MemoryProposalSchema.safeParse(invalid).success).toBe(false);
    for (const extra of [{ report: {} }, { history: [] }, { roomAnswers: [] }, { ownerAccountId }])
      expect(MemoryProposalSchema.safeParse({ kind: "create", draft: { ...draft, ...extra } }).success).toBe(false);
  });
});

describe("account-scoped memory sync", () => {
  const pull = { ...envelope, cursor: null, mutations: [] };
  const create = { kind: "create", id, baseVersion: 0, draft, aiEnabled: false };
  const update = { kind: "update", id, baseVersion: 2, draft };
  const revoke = { kind: "set-access", id, baseVersion: 2, aiEnabled: false };
  const remove = { kind: "delete", id, baseVersion: 2 };

  it("derives the owner from authentication, accepts pulls and one operation per id", () => {
    expect(MemorySyncRequestSchema.parse(pull)).toEqual(pull);
    for (const mutation of [create, update, revoke, remove])
      expect(MemorySyncRequestSchema.parse({ ...pull, mutations: [mutation] }).mutations).toEqual([mutation]);
    for (const invalid of [
      { ownerAccountId }, { history: [] }, { cursor: "" }, { mutations: [update, { ...remove, id: id.toUpperCase() }] },
    ]) expect(MemorySyncRequestSchema.safeParse({ ...pull, ...invalid }).success).toBe(false);
  });

  it("prevents edits from restoring access and deletion metadata from retaining content", () => {
    for (const invalid of [
      { ...create, baseVersion: 1 }, { ...update, aiEnabled: true }, { ...update, baseVersion: 0 },
      { ...revoke, draft }, { ...remove, ownerAccountId }, { ...remove, draft },
    ]) expect(MemoryMutationSchema.safeParse(invalid).success).toBe(false);
    expect(MemoryTombstoneSchema.safeParse({ ...tombstone, summary: card.summary }).success).toBe(false);
  });

  it("fits a maximum draft but requires oversized batches to paginate, counting conflicts too", () => {
    const large = {
      ...draft, title: "名".repeat(120), summary: "文".repeat(2000),
      people: Array.from({ length: 20 }, (_, i) => String(i).padStart(80, "人")),
      timeline: Array.from({ length: 200 }, (_, i) => ({
        ...entry, id: `33333333-3333-4333-8333-${String(i).padStart(12, "0")}`, content: "文".repeat(1000),
      })),
    };
    const mutation = { ...create, draft: large };
    const current = { ...card, ...large };
    expect(MemorySyncRequestSchema.safeParse({ ...pull, mutations: [mutation] }).success).toBe(true);
    expect(MemorySyncResponseSchema.safeParse({ ...page, changes: [current] }).success).toBe(true);
    expect(MemorySyncRequestSchema.safeParse({ ...pull, mutations: [mutation, { ...mutation, id: other }] }).success).toBe(false);
    expect(MemorySyncResponseSchema.safeParse({
      ...page, changes: [{ ...current, id: other }], conflicts: [{ id, reason: "version", current }],
    }).success).toBe(false);
  });

  it("binds conflicts to the actual current record for each reason", () => {
    const deleted = { id, reason: "deleted", current: tombstone };
    const revoked = { id, reason: "access-revoked", current: { ...card, aiEnabled: false } };
    for (const conflict of [deleted, revoked, { id, reason: "version", current: card }])
      expect(MemoryConflictSchema.parse(conflict)).toEqual(conflict);
    for (const invalid of [
      { ...deleted, id: other }, { ...deleted, current: card }, { ...revoked, current: card },
      { ...revoked, reason: "version" },
      { id, reason: "version", current: { ...card, updatedAt: "2024-02-29T01:59:59Z" } },
    ])
      expect(MemoryConflictSchema.safeParse(invalid).success).toBe(false);
  });

  it("rejects mixed accounts and contradictory results across changes and conflicts", () => {
    const conflict = { id, reason: "deleted", current: tombstone };
    expect(MemorySyncResponseSchema.parse(page)).toEqual(page);
    const finalPage = { ...page, changes: [{ ...card, id: other }], conflicts: [conflict], hasMore: false };
    expect(MemorySyncResponseSchema.parse(finalPage)).toEqual(finalPage);
    for (const invalid of [
      { ...page, changes: [card, tombstone] }, { ...page, conflicts: [conflict] },
      { ...page, changes: [{ ...card, ownerAccountId: other }] },
      { ...finalPage, conflicts: [{ ...conflict, current: { ...tombstone, ownerAccountId: other } }] },
    ]) expect(MemorySyncResponseSchema.safeParse(invalid).success).toBe(false);
  });
});
