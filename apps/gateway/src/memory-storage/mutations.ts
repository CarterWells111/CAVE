import type { MemoryConflict, MemoryMutation } from "@cave/contracts/v2";
import type { RecordValue } from "./cipher";

type Decision = { write: RecordValue; staleRevoke?: boolean } | { unchanged: RecordValue } | { conflict: MemoryConflict };

export function conflict(current: RecordValue): MemoryConflict {
  const { id } = current;
  if ("deletedAt" in current) return { id, reason: "deleted", current };
  return current.aiEnabled
    ? { id, reason: "version", current: { ...current, aiEnabled: true } }
    : { id, reason: "access-revoked", current: { ...current, aiEnabled: false } };
}

// All inputs have passed strict contract parsing. Content edits cannot implicitly
// grant access. Revocations and deletion also apply across a version gap, since
// a device can prioritize them ahead of its offline edits.
export function decide(
  ownerAccountId: string, mutation: MemoryMutation, current: RecordValue | undefined,
): Decision {
  const id = mutation.id.toLowerCase();
  if (current && "deletedAt" in current) {
    return mutation.kind === "delete" ? { unchanged: current } : { conflict: { id, reason: "deleted", current } };
  }
  const version = (current?.version ?? 0) + 1;
  const now = new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) : 0)).toISOString();
  if (mutation.kind === "delete") return { write: { ownerAccountId, id, version, deletedAt: now } };
  if (!current) {
    if (mutation.kind !== "create") throw new Error("memory-missing");
    return { write: {
      ownerAccountId, id, version, ...mutation.draft, aiEnabled: mutation.aiEnabled, createdAt: now, updatedAt: now,
    } };
  }
  // Only a receipt for this request proves it was accepted. Another device may
  // have independently submitted the same change at the same base version.
  if (mutation.kind === "set-access" && !mutation.aiEnabled) {
    const staleRevoke = current.version !== mutation.baseVersion;
    if (!current.aiEnabled && staleRevoke) return { conflict: conflict(current) };
    return { write: { ...current, version, aiEnabled: false, updatedAt: now }, staleRevoke };
  }
  if (mutation.kind === "create" || current.version !== mutation.baseVersion) {
    return { conflict: conflict(current) };
  }
  const change = mutation.kind === "update" ? mutation.draft : { aiEnabled: mutation.aiEnabled };
  return { write: { ...current, ...change, version, updatedAt: now } };
}
