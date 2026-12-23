import {
  MEMORY_CATEGORY_LABELS, type MemoryCard, type MemoryContext, type MemoryMutation, type MemoryProposal,
} from "@cave/contracts/v2";
import { planMemoryMutation, selectMemoryContext } from "../memory-intelligence";
import type { MemoryStore } from "../memory-storage";
import type { Library, MemoryLink, MemoryView } from "./index";

export function memoryView(card: MemoryCard): MemoryView {
  return {
    id: card.id, revision: String(card.version), title: card.title, summary: card.summary,
    updatedAt: card.updatedAt, category: MEMORY_CATEGORY_LABELS[card.category], aiEnabled: card.aiEnabled,
    timeline: card.timeline.map(({ id, date, content }) => ({ id, date, text: content })),
  };
}

type LibraryData = Pick<Library, "memories" | "error" | "syncNotice" | "loading" | "conflicts">;
const EMPTY: LibraryData = { memories: [], error: null, syncNotice: null, loading: true };

export function createMemoryLibrary(accountId: string, store: MemoryStore, createId: () => string) {
  let alive = true;
  let nextRetry: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 5000;
  let sequence = 0;
  let data = EMPTY;
  const accessListeners = new Set<() => void>();
  function invalidateAccess() {
    accessListeners.forEach(notify => notify());
  }
  const listeners = new Set<() => void>();
  function publish(patch: Partial<LibraryData>) {
    if (!alive) return;
    data = { ...data, ...patch };
    listeners.forEach(notify => notify());
  }
  async function read() {
    const task = ++sequence;
    try {
      const [cards, conflicts] = await Promise.all([store.list(), store.listConflicts()]);
      if (sequence !== task) return;
      const memories = cards.filter(card => card.ownerAccountId === accountId).map(memoryView);
      if (data.memories.some(prev => prev.aiEnabled && !memories.some(next =>
        next.id === prev.id && next.revision === prev.revision && next.aiEnabled))) invalidateAccess();
      publish({
        memories,
        conflicts: conflicts.filter(({ local, current }) => [local, current].every(c =>
          c.ownerAccountId === accountId)).map(({ local, current }) =>
          ({ local: memoryView(local), current: memoryView(current) })),
        loading: false, error: null,
      });
    } catch {
      if (sequence === task) {
        invalidateAccess();
        publish({ memories: [], conflicts: [], loading: false, error: "暂时无法读取本机记忆，请重试。" });
      }
    }
  }
  const unsubscribe = store.subscribe(() => { void read(); });
  async function sync() {
    if (!alive) return false;
    try {
      await store.sync();
      clearTimeout(nextRetry);
      nextRetry = undefined;
      retryDelay = 5000;
      publish({ syncNotice: null });
      return alive;
    } catch {
      publish({ syncNotice: "暂时无法同步。仍可查看本机记忆，联网后重试。" });
      // The connection can return while the app remains open. Drain pending
      // revocations without waiting for a new chat, navigation or a relaunch.
      if (alive && nextRetry === undefined) {
        nextRetry = setTimeout(() => {
          nextRetry = undefined;
          void sync();
        }, retryDelay);
        retryDelay = Math.min(120000, retryDelay * 2);
      }
      return false;
    }
  }
  function refresh() {
    void read();
    void sync();
  }
  async function requireCard(id: string, revision: string) {
    const card = (await store.list()).find(value => value.id === id && value.ownerAccountId === accountId);
    if (!alive || !card || String(card.version) !== revision) throw new Error("memory-version-changed");
    return card;
  }
  const updateMemory: Library["updateMemory"] = async (id, revision, edit) => {
    invalidateAccess();
    const original = await requireCard(id, revision);
    let version = original.version;
    const change = async (mutation: MemoryMutation) => {
      const updated = await store.mutate(mutation);
      if (!updated) throw new Error("memory-removed");
      version = updated.version;
    };
    const contentChanged = original.title !== edit.title || original.summary !== edit.summary ||
      original.timeline.length !== edit.timeline.length || original.timeline.some((line, i) => {
        const next = edit.timeline[i];
        return !next || next.id !== line.id || next.date !== line.date || next.text !== line.content;
      });
    // Revoke before any edit. Only grant access after all edits succeeded.
    try {
      if (original.aiEnabled && !edit.aiEnabled) {
        await change({ kind: "set-access", id, aiEnabled: false, baseVersion: version });
      }
      if (contentChanged) {
        // A manual correction also revokes hidden name metadata. Keep only
        // names the user can still see in the corrected overview.
        const people = original.people.filter(person =>
          edit.title.includes(person) || edit.summary.includes(person));
        await change({ kind: "update", id, baseVersion: version, draft: {
          title: edit.title, summary: edit.summary, category: original.category, people,
          timeline: edit.timeline.map(line => ({ id: line.id, date: line.date, content: line.text })),
        } });
      }
      if (!original.aiEnabled && edit.aiEnabled) {
        await change({ kind: "set-access", id, aiEnabled: true, baseVersion: version });
      }
    } finally {
      refresh();
    }
  };
  const deleteMemory: Library["deleteMemory"] = async (id, revision) => {
    invalidateAccess();
    const card = await requireCard(id, revision);
    await store.mutate({ kind: "delete", id, baseVersion: card.version });
    refresh();
  };
  async function selectMemories(text: string) {
    if (!await sync()) return [];
    const cards = await store.listForAI();
    return alive ? selectMemoryContext({ accountId, cards, text }) : [];
  }
  async function applyProposal(
    proposal: MemoryProposal, sent: readonly MemoryContext[], userText: string,
  ): Promise<MemoryLink | null> {
    if (!alive || !await sync()) return null;
    const cards = await store.list();
    if (!alive) return null;
    const mutation = planMemoryMutation({ accountId, cards, sent, proposal, userText, createId });
    if (!mutation) return null;
    const saved = await store.mutate(mutation);
    refresh();
    if (!saved || !alive || mutation.kind !== "create" || !saved.aiEnabled) return null;
    return { id: saved.id, title: saved.title, kind: "created" };
  }
  return {
    read: () => data,
    subscribeMemories(listener: () => void) {
      accessListeners.add(listener);
      return () => { accessListeners.delete(listener); };
    },
    async discardConflict(id: string, revision: string) {
      const card = await requireCard(id, revision);
      await store.discardConflict(id, card.version);
      await read();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh, updateMemory, deleteMemory, selectMemories, applyProposal,
    dispose() {
      alive = false;
      clearTimeout(nextRetry);
      unsubscribe();
      listeners.clear();
      accessListeners.clear();
      store.invalidate();
    },
  };
}
