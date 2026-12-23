import { z } from "zod";
import { Envelope, Id, Timestamp } from "./common";

export const MemoryCategorySchema = z.enum([
  "about-me", "body", "relationships", "boundaries", "experiences", "growth",
]);
export const MemoryFilterSchema = z.enum(["all", ...MemoryCategorySchema.options]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;
export type MemoryFilter = z.infer<typeof MemoryFilterSchema>;
export const MEMORY_CATEGORY_LABELS = {
  all: "全部",
  "about-me": "关于我",
  body: "身体与感受",
  relationships: "关系",
  boundaries: "边界与偏好",
  experiences: "经历",
  growth: "情绪与成长",
} as const satisfies Record<MemoryFilter, string>;

function uniqueIds(items: { id: string }[]) {
  return new Set(items.map(item => item.id.toLowerCase())).size === items.length;
}

const Version = z.int().positive();
const Cursor = z.string().min(1).max(512).refine(value => value.trim() === value);
const text = (max: number) => z.string().trim().min(1).max(max);
const Overview = {
  title: text(120),
  category: MemoryCategorySchema,
  summary: text(2000),
  people: z.array(text(80)).max(20).refine(names => new Set(names).size === names.length),
};
export const MemoryTimelineEntrySchema = z.strictObject({
  id: Id, date: z.iso.date(), content: text(1000),
});
export const MemoryDraftSchema = z.strictObject({
  ...Overview,
  timeline: z.array(MemoryTimelineEntrySchema).min(1).max(200).refine(uniqueIds),
});
export const MemoryReferenceSchema = z.strictObject({ id: Id, version: Version });
export const MemoryContextSchema = z.strictObject({
  ...MemoryReferenceSchema.shape, ...Overview, aiEnabled: z.literal(true),
});
const Owned = { ...MemoryReferenceSchema.shape, ownerAccountId: Id };
export const MemoryCardSchema = z.strictObject({
  ...Owned, ...MemoryDraftSchema.shape, aiEnabled: z.boolean(),
  createdAt: Timestamp, updatedAt: Timestamp,
}).refine(card => Date.parse(card.createdAt) <= Date.parse(card.updatedAt), {
  path: ["updatedAt"], message: "A memory cannot be updated before its creation",
});
export const MemoryTombstoneSchema = z.strictObject({ ...Owned, deletedAt: Timestamp });

// A proposal is never a sync mutation. The app rechecks access and version before applying it.
const Existing = { id: Id, baseVersion: Version };
export const MemoryProposalSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("create"), draft: MemoryDraftSchema }),
  z.strictObject({
    kind: z.literal("update"), ...Existing, summary: Overview.summary, entry: MemoryTimelineEntrySchema,
  }),
]);
export const MemoryMutationSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("create"), id: Id, baseVersion: z.literal(0), draft: MemoryDraftSchema, aiEnabled: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("update"), ...Existing, draft: MemoryDraftSchema }),
  z.strictObject({ kind: z.literal("set-access"), ...Existing, aiEnabled: z.boolean() }),
  z.strictObject({ kind: z.literal("delete"), ...Existing }),
]);
export const MemoryConflictSchema = z.discriminatedUnion("reason", [
  z.strictObject({
    id: Id, reason: z.literal("version"), current: MemoryCardSchema.safeExtend({ aiEnabled: z.literal(true) }),
  }),
  z.strictObject({ id: Id, reason: z.literal("deleted"), current: MemoryTombstoneSchema }),
  z.strictObject({
    id: Id, reason: z.literal("access-revoked"), current: MemoryCardSchema.safeExtend({ aiEnabled: z.literal(false) }),
  }),
]).refine(conflict => conflict.id.toLowerCase() === conflict.current.id.toLowerCase(), {
  path: ["current", "id"], message: "Conflict must describe the same memory",
});

// Leave enough room for one maximally sized card. Headers and ids have separate bounds.
function fitsPage(drafts: MemoryDraft[]) {
  let remaining = 220_000;
  for (const draft of drafts) {
    remaining -= draft.title.length + draft.summary.length;
    for (const person of draft.people) remaining -= person.length;
    for (const entry of draft.timeline) remaining -= entry.content.length;
    if (remaining < 0) return false;
  }
  return true;
}

// The gateway derives the owner from authentication. An empty mutation list is a pull.
export const MemorySyncRequestSchema = z.strictObject({
  ...Envelope,
  cursor: Cursor.nullable(),
  mutations: z.array(MemoryMutationSchema).max(50).refine(uniqueIds),
}).refine(request => fitsPage(request.mutations.flatMap(item => "draft" in item ? [item.draft] : [])), {
  path: ["mutations"], message: "Split large memory drafts across requests",
});
export const MemorySyncResponseSchema = z.strictObject({
  ...Envelope,
  ownerAccountId: Id,
  cursor: Cursor,
  hasMore: z.boolean(),
  changes: z.array(z.union([MemoryCardSchema, MemoryTombstoneSchema])).max(100),
  conflicts: z.array(MemoryConflictSchema).max(50),
}).superRefine((page, context) => {
  const records = [...page.changes, ...page.conflicts.map(conflict => conflict.current)];
  if (!uniqueIds(records))
    context.addIssue({ code: "custom", message: "A sync page must contain at most one result per memory" });
  if (records.some(record => record.ownerAccountId.toLowerCase() !== page.ownerAccountId.toLowerCase()))
    context.addIssue({ code: "custom", message: "All sync results must belong to the requested account" });
  if (!fitsPage(records.flatMap(item => "timeline" in item ? [item] : [])))
    context.addIssue({ code: "custom", message: "Split large memory results across pages" });
});

export type MemoryTimelineEntry = z.infer<typeof MemoryTimelineEntrySchema>;
export type MemoryDraft = z.infer<typeof MemoryDraftSchema>;
export type MemoryReference = z.infer<typeof MemoryReferenceSchema>;
export type MemoryContext = z.infer<typeof MemoryContextSchema>;
export type MemoryCard = z.infer<typeof MemoryCardSchema>;
export type MemoryTombstone = z.infer<typeof MemoryTombstoneSchema>;
export type MemoryProposal = z.infer<typeof MemoryProposalSchema>;
export type MemoryMutation = z.infer<typeof MemoryMutationSchema>;
export type MemoryConflict = z.infer<typeof MemoryConflictSchema>;
export type MemorySyncRequest = z.infer<typeof MemorySyncRequestSchema>;
export type MemorySyncResponse = z.infer<typeof MemorySyncResponseSchema>;
