import {
  MemoryCardSchema, MemoryContextSchema, MemoryReferenceSchema,
  type MemoryCard, type MemoryContext, type MemoryReference,
} from "@cave/contracts/v2";
import { createEventScorer } from "./matching";

type CardSnapshot = { accountId: string; cards: readonly MemoryCard[] };
const MAX_CARDS = 4;
const MAX_CONTEXT_CHARS = 4_000;

// Inspect only identity and access metadata before parsing or scoring contents.
// Conflicting copies (including a tombstone and a stale card) fail closed.
export function eligibleCards(accountId: string, cards: readonly MemoryCard[]): MemoryCard[] {
  if (!accountId) return [];
  const unique = new Map<string, MemoryCard | null>();
  for (const card of cards) {
    if (card?.ownerAccountId !== accountId || typeof card.id !== "string") continue;
    const key = card.id.toLowerCase();
    unique.set(key, unique.has(key) || card.aiEnabled !== true || "deletedAt" in card ? null : card);
  }
  const allowed: MemoryCard[] = [];
  for (const card of unique.values()) {
    if (!card) continue;
    const parsed = MemoryCardSchema.safeParse(card);
    if (parsed.success && parsed.data.aiEnabled) allowed.push(parsed.data);
  }
  return allowed;
}

function overview({ id, version, title, category, summary, people }: MemoryCard): MemoryContext {
  return { id, version, title, category, summary, people: [...people], aiEnabled: true };
}

export function matchesSnapshot(card: MemoryCard, context: MemoryContext): boolean {
  return card.aiEnabled && MemoryContextSchema.safeParse(context).success
    && card.id === context.id && card.version === context.version
    && card.title === context.title && card.category === context.category && card.summary === context.summary
    && card.people.length === context.people.length && card.people.every((name, i) => name === context.people[i]);
}

export function selectMemoryContext({ accountId, cards, text }: CardSnapshot & { text: string }): MemoryContext[] {
  if (!text.trim()) return [];
  const allowed = eligibleCards(accountId, cards);
  const relevance = createEventScorer(text, allowed.flatMap(card => card.people));
  const ranked = allowed.map(card => ({ card, score: relevance(card) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || Date.parse(b.card.updatedAt) - Date.parse(a.card.updatedAt)
      || a.card.id.localeCompare(b.card.id));
  const selected: MemoryContext[] = [];
  let remaining = MAX_CONTEXT_CHARS;
  for (const { card } of ranked) {
    // Keep the exact overview for server verification, never a truncated replacement.
    const size = card.title.length + card.summary.length + card.people.join("").length;
    if (size > remaining) continue;
    selected.push(overview(card));
    remaining -= size;
    if (selected.length === MAX_CARDS) break;
  }
  return selected;
}

/** Recheck the response against the sent context and a fresh account snapshot before showing sources. */
export function filterMemoryReferences({ accountId, cards, sent, references }: CardSnapshot & {
  sent: readonly MemoryContext[];
  references: readonly MemoryReference[];
}): MemoryReference[] {
  if (!references.length || !sent.length || sent.length > 10 || references.length > 10) return [];
  const current = new Map(eligibleCards(accountId, cards).map(card => [card.id, card]));
  const approved = new Map<string, number>();
  for (const context of sent) {
    const card = current.get(context.id);
    if (!card || !matchesSnapshot(card, context) || approved.has(context.id)) return [];
    approved.set(context.id, context.version);
  }
  const result: MemoryReference[] = [];
  for (const reference of references) {
    const parsed = MemoryReferenceSchema.safeParse(reference);
    if (!parsed.success || approved.get(parsed.data.id) !== parsed.data.version) continue;
    result.push(parsed.data);
    approved.delete(parsed.data.id);
  }
  return result;
}
