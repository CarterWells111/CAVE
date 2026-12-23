import {
  MemoryMutationSchema,
  type MemoryCard,
  type MemoryConflict,
  type MemoryMutation,
  type MemorySyncResponse,
  type MemoryTombstone,
} from "@cave/contracts/v2";
import type { MemoryState } from "./persistence";

function revokes(item: MemoryMutation) {
  return item.kind === "set-access" && !item.aiEnabled;
}

function markPrivateEdit(state: MemoryState, id: string, active: boolean) {
  const ids = (state.privateEditIds ?? []).filter(value => value !== id);
  if (active) ids.push(id);
  if (ids.length) state.privateEditIds = ids;
  else delete state.privateEditIds;
}

function replace(state: MemoryState, record: MemoryCard | MemoryTombstone) {
  state.cards = state.cards.filter(card => card.id !== record.id);
  if (state.privateEditIds?.includes(record.id) && !state.pending.some(item => item.id === record.id && item.kind === "update")) {
    markPrivateEdit(state, record.id, false);
  }
  if ("deletedAt" in record) {
    state.unresolved = state.unresolved.filter(card => card.id !== record.id);
    state.tombstones = state.tombstones.filter(item => item.id !== record.id);
    state.tombstones.push(record);
  } else {
    // A subsequent revocation discards enabled drafts, including AI edits.
    // Private drafts remain local and continue blocking selection for AI.
    if (!record.aiEnabled) {
      state.unresolved = state.unresolved.filter(card => card.id !== record.id || !card.aiEnabled);
    }
    state.cards.push(record);
  }
}

// Cut off any queued grants. Send revocation ahead of edits, preserving only the
// latest draft. A create with a lost response may already exist on another device.
function prioritizeRevoke(state: MemoryState, card: MemoryCard) {
  const { id } = card;
  const queue = state.pending.filter(item => item.id === id);
  const first = queue[0];
  const creating = first?.kind === "create";
  const baseVersion = creating ? 1 : first?.baseVersion ?? card.version;
  const pending: MemoryMutation[] = [];
  if (creating) pending.push({ ...first, aiEnabled: false });
  pending.push({ id, kind: "set-access", baseVersion, aiEnabled: false });
  if (queue.some(item => item.kind === "update")) {
    const { title, category, summary, people, timeline } = card;
    pending.push({ id, kind: "update", baseVersion: baseVersion + 1,
      draft: { title, category, summary, people, timeline } });
  }
  state.pending = pending.concat(state.pending.filter(item => item.id !== id));
}

export function applyLocal(
  state: MemoryState, ownerAccountId: string, input: MemoryMutation, now: number,
): MemoryCard | null {
  const parsed = MemoryMutationSchema.safeParse(input);
  if (!parsed.success) throw new Error("memory-invalid");
  const id = parsed.data.id.toLowerCase();
  const mutation = { ...parsed.data, id };
  const current = state.cards.find(card => card.id === id);
  if (state.tombstones.some(item => item.id === id)) throw new Error("memory-deleted");
  // A privacy change replaces the queued payload. Never reuse its old request ID.
  state.retry = state.retry.filter(item => item.id !== null &&
    (item.id !== id || (mutation.kind !== "delete" && !revokes(mutation))));
  const updatedAt = new Date(Math.max(now, current ? Date.parse(current.updatedAt) : 0)).toISOString();
  let card: MemoryCard;
  if (mutation.kind === "create") {
    if (current) throw new Error("memory-conflict");
    card = { ...mutation.draft, id, ownerAccountId, version: 1, aiEnabled: mutation.aiEnabled,
      createdAt: updatedAt, updatedAt };
  } else {
    if (!current || (mutation.baseVersion !== current.version &&
        mutation.kind !== "delete" && !revokes(mutation))) throw new Error("memory-conflict");
    const version = current.version + 1;
    if (mutation.kind === "delete") {
      // Purge unsent content even if a previous push might still be in flight.
      state.pending = state.pending.filter(item => item.id !== id);
      state.pending.unshift({ ...mutation, baseVersion: current.version });
      replace(state, { id, ownerAccountId, version, deletedAt: updatedAt });
      return null;
    }
    card = { ...current, version, updatedAt,
      ...(mutation.kind === "update" ? mutation.draft : { aiEnabled: mutation.aiEnabled }) };
  }
  if (mutation.kind === "update") {
    state.unresolved = state.unresolved.filter(item => item.id !== id);
    // A later permission toggle can change the optimistic card's aiEnabled
    // before this edit is acknowledged. Record its origin at the time of edit.
    markPrivateEdit(state, id, !card.aiEnabled);
  }
  if (current && revokes(mutation)) {
    prioritizeRevoke(state, current);
  } else if (mutation.kind === "create") {
    state.pending.push(mutation);
  } else {
    // Optimistic local revisions can run ahead when a revoke supersedes edits.
    const tail = state.pending.filter(item => item.id === id).at(-1);
    state.pending.push(tail ? { ...mutation, baseVersion: tail.baseVersion + 1 } : mutation);
  }
  replace(state, card);
  return card;
}

function assertOwner(record: MemoryCard | MemoryTombstone, accountId: string) {
  if (record.ownerAccountId !== accountId || record.id !== record.id.toLowerCase()) {
    throw new Error("memory-invalid-response");
  }
}

export function acknowledge(
  state: MemoryState, sent: MemoryMutation, page: MemorySyncResponse,
): MemoryConflict | undefined {
  const conflict = page.conflicts[0];
  const record = conflict?.current ?? page.changes[0];
  if (!record || page.changes.length + page.conflicts.length !== 1 || record.id !== sent.id) {
    throw new Error("memory-invalid-response");
  }
  assertOwner(record, page.ownerAccountId);
  if ("deletedAt" in record) {
    state.pending = state.pending.filter(item => item.id !== sent.id);
    replace(state, record);
    return conflict;
  }
  if (sent.kind === "delete" || (!conflict && revokes(sent) && record.aiEnabled)) {
    throw new Error("memory-privacy-conflict");
  }
  state.pending.shift();
  const remaining = state.pending.filter(item => item.id === sent.id);
  if (conflict) {
    // A retry of an initially enabled create may conflict with the disabled
    // version now queued. Still revoke the remote copy, never restore access.
    if (sent.kind === "create" && remaining.some(revokes) && record.version === 1 &&
        JSON.stringify(sent.draft) === JSON.stringify({
          title: record.title, category: record.category, summary: record.summary,
          people: record.people, timeline: record.timeline,
        })) return conflict;
    state.pending = state.pending.filter(item => item.id !== sent.id);
    if (remaining.some(revokes) || (revokes(sent) && record.aiEnabled)) {
      // A lost receipt may be replayed after a newer grant on another device.
      // The next attempt is a new revoke against that newer version.
      if (record.version <= sent.baseVersion) throw new Error("memory-privacy-conflict");
      state.pending.unshift({ kind: "set-access", id: sent.id, aiEnabled: false, baseVersion: record.version });
      replace(state, { ...record, aiEnabled: false, version: record.version + 1 });
      return conflict;
    }
    const local = state.cards.find(card => card.id === sent.id);
    // The gateway reports all conflicts on disabled cards as access-revoked,
    // including concurrent manual edits made while both devices had AI off.
    const privateEdit = state.privateEditIds?.includes(sent.id);
    if (local && (conflict.reason === "version" || privateEdit) &&
        [sent, ...remaining].some(item => item.kind === "update" || item.kind === "create")) {
      state.unresolved = state.unresolved.filter(item => item.id !== sent.id);
      state.unresolved.push(privateEdit ? { ...local, aiEnabled: false } : local);
    }
  }
  if (conflict || remaining.length === 0) replace(state, record);
  return conflict;
}

export function acceptPull(state: MemoryState, page: MemorySyncResponse) {
  if (page.conflicts.length || (page.hasMore && state.cursor === page.cursor)) {
    throw new Error("memory-invalid-response");
  }
  for (const record of page.changes) {
    assertOwner(record, page.ownerAccountId);
    if ("deletedAt" in record) {
      replace(state, record);
      continue;
    }
    if (state.tombstones.some(item => item.id === record.id)) continue;
    const current = state.cards.find(card => card.id === record.id);
    if (!current || current.version < record.version ||
        (current.version === record.version && current.aiEnabled && !record.aiEnabled)) {
      replace(state, record);
    }
  }
  state.cursor = page.cursor;
}
