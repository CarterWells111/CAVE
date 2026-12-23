import { CHAT_SESSION_IDLE_MS } from "@cave/contracts/v2";
import { z } from "zod";
import type { AssistantConversation, AssistantHistoryRepository } from "../assistant/history/assistant-history-repository";
import type { ChatLine, HistoryItem } from "../cave-bridge";

export type LocalSession = {
  id: string;
  lastActivityAt: number;
  messages: Array<ChatLine & { createdAt: string; replay: boolean }>;
};

type Snapshot = { history: HistoryItem[]; active: LocalSession | null; opened: boolean };
const format = "cave-chat-v2";
const markerId = "cave-chat-v2:opened";
const metadata = z.strictObject({ id: z.uuid(), role: z.enum(["user", "assistant"]), replay: z.boolean() });

// Keep the first-open marker in the same encrypted, owner-scoped store. An
// explicit pointer means deleting the latest chat never reopens an older one.
function marker(id?: string): AssistantConversation {
  const at = new Date().toISOString();
  return {
    id: markerId, journeyId: format, title: "首次打开", turns: [],
    createdAt: at, updatedAt: at, draft: id ?? "",
  };
}

// v1 limits questions to 1000 characters. Use one row per line, with the
// 2000-character response slot for either role. Never serialize links, request
// context, report objects, proposals, or other properties of the live session.
function encode(session: LocalSession): AssistantConversation {
  const first = session.messages[0];
  if (!first || !z.uuid().safeParse(session.id).success) throw new Error("invalid-chat-session");
  const title = session.messages.find(line => line.role === "user")?.text ?? "内界对话";
  return {
    id: session.id, journeyId: format, title: Array.from(title.trim()).slice(0, 40).join(""),
    createdAt: first.createdAt, updatedAt: new Date(session.lastActivityAt).toISOString(),
    turns: session.messages.map(({ id, role, replay, text, createdAt, links }) => ({
      question: JSON.stringify(metadata.parse({ id, role, replay: replay && !links?.length })),
      createdAt,
      response: { message: text, status: "ok", providerMode: "live", observations: [], sources: [] },
    })),
  };
}

function decode(row: AssistantConversation): LocalSession {
  const messages = row.turns.map(({ question, response, createdAt }) => {
    if (!createdAt) throw new Error("missing-message-date");
    let header: unknown;
    try { header = JSON.parse(question); } catch { throw new Error("invalid-message-header"); }
    return { ...metadata.parse(header), createdAt, text: response.message };
  });
  return { id: row.id, messages, lastActivityAt: Date.parse(row.updatedAt) };
}

function current(session: LocalSession, now: number): boolean {
  const elapsed = now - session.lastActivityAt;
  if (!(elapsed >= 0 && elapsed < CHAT_SESSION_IDLE_MS) || !z.uuid().safeParse(session.id).success) return false;
  let previous: number | undefined;
  for (const message of session.messages) {
    const at = Date.parse(message.createdAt);
    if (previous !== undefined && !(at >= previous && at - previous < CHAT_SESSION_IDLE_MS)) return false;
    previous = at;
  }
  return previous === session.lastActivityAt;
}

function legacyLines(row: AssistantConversation): ChatLine[] {
  return row.turns.flatMap(({ question, response }, index) => [
    { role: "user" as const, id: `${row.id}-u${index}`, text: question },
    {
      role: "assistant" as const, id: `${row.id}-a${index}`,
      text: [response.message, response.question, response.summary, ...response.observations.map(item => item.text)]
        .filter(Boolean).join("\n\n"),
    },
  ]);
}

// Serialize across remounts. A new hook must wait for pending saves and for
// cleanup of any write that crossed a committed owner/all-data clear.
const queues = new WeakMap<AssistantHistoryRepository, Promise<void>>();

export function createCaveHistory(repository: AssistantHistoryRepository, accountId: string) {
  const closed = new Set<string>();
  function enqueue<T>(operation: (cleared: () => boolean) => Promise<T>): Promise<T> {
    let cancelled = false;
    const unsubscribe = repository.subscribeToOwnerClear?.(accountId, () => { cancelled = true; });
    const job = (queues.get(repository) ?? Promise.resolve())
      .then(() => operation(() => cancelled))
      .finally(() => unsubscribe?.());
    queues.set(repository, job.then(() => undefined, () => undefined));
    return job;
  }

  async function write(row: AssistantConversation, cleared: () => boolean) {
    if (cleared()) return;
    await repository.save(accountId, row);
    if (cleared()) await repository.delete(accountId, row.id);
  }

  return {
    subscribeToClear(listener: () => void) {
      return repository.subscribeToOwnerClear?.(accountId, listener) ?? (() => undefined);
    },
    load(now: number): Promise<Snapshot> {
      return enqueue(async cleared => {
        const rows = await repository.list(accountId);
        const state = rows.find(row => row.id === markerId && row.journeyId === format);
        const history: HistoryItem[] = [];
        let active: LocalSession | null = null;
        for (const row of rows) {
          if (row === state) continue;
          const { id, title, updatedAt } = row;
          const session = row.journeyId === format ? decode(row) : null;
          if (session && state?.draft === id && current(session, now)) active = session;
          const messages = session
            ? session.messages.map(({ id, role, text }) => ({ id, role, text }))
            : legacyLines(row);
          history.push({ id, title, updatedAt, messages });
        }
        if (state?.draft && !active) await write(marker(), cleared);
        if (cleared()) return { history: [], active: null, opened: false };
        history.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
        return { history, active, opened: Boolean(state) };
      });
    },
    markOpened(): Promise<void> {
      return enqueue(async cleared => {
        const rows = await repository.list(accountId);
        if (!rows.some(row => row.id === markerId)) await write(marker(), cleared);
      });
    },
    startNew(previousId?: string): Promise<void> {
      return enqueue(async cleared => {
        if (previousId) closed.add(previousId);
        // Queue after prior saves, even if startup has not read the pointer yet.
        // Only the first-open marker is persisted until the next real message.
        try {
          await write(marker(), cleared);
        } catch {
          if (cleared()) return;
          // If overwriting the pointer fails, prefer losing the first-open flag
          // to reopening a private conversation on the next launch.
          await repository.delete(accountId, markerId);
          await write(marker(), cleared);
        }
      });
    },
    expire(id: string): Promise<void> {
      return enqueue(async cleared => {
        closed.add(id);
        if (cleared()) return;
        const rows = await repository.list(accountId);
        // Never clear a newer session's pointer or recreate a cleared owner's marker.
        if (rows.some(row => row.id === markerId && row.journeyId === format && row.draft === id)) {
          await write(marker(), cleared);
        }
      });
    },
    async save(session: LocalSession) {
      const row = encode(session);
      await enqueue(async cleared => {
        if (closed.has(row.id)) return;
        await write(marker(row.id), cleared);
        await write(row, cleared);
      });
    },
    delete(id: string): Promise<void> {
      return enqueue(async cleared => {
        if (id === markerId || cleared()) return;
        await repository.delete(accountId, id);
        closed.add(id);
      });
    },
  };
}
