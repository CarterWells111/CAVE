import {
  CHAT_SESSION_IDLE_MS, type ChatMessage, type ChatRequest, type ChatUsage, type MemoryContext,
  type MemoryProposal, type ReportContext,
} from "@cave/contracts/v2";
import { randomUUID } from "expo-crypto";
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { AppState, type AppStateStatus } from "react-native";

import type { AssistantHistoryRepository } from "../assistant/history/assistant-history-repository";
import type { HistoryItem, MemoryLink, OverlayProps, ReadyReport } from "../cave-bridge";
import { canExtractMemory } from "../memory-intelligence";
import { CaveClientError, createCaveClient, type CaveClientOptions } from "./client";
import { canGreet, introduction, isChoiceOnly, publicReport, reportAnalysis, requestMessages } from "./conversation";
import { createCaveHistory, type LocalSession } from "./history";

export type CaveChatOptions = CaveClientOptions & {
  /** The host must explicitly authorize a healthy signed-in adult session. */
  enabled: boolean;
  accountId: string | null | undefined;
  historyRepository: AssistantHistoryRepository | null | undefined;
  displayName?: string | null | undefined;
  addressPreference?: "你" | "妳";
  /** Invalidate visible source links synchronously on local edits or sync. */
  subscribeMemories?(listener: () => void): () => void;
  selectMemories?(text: string): Promise<MemoryContext[]>;
  applyProposal?(proposal: MemoryProposal, sent: readonly MemoryContext[], userText: string): Promise<MemoryLink | null>;
};

type Snapshot = Pick<OverlayProps, "messages" | "draft" | "busy" | "error" | "remaining" | "greeting" | "suggestions"> & {
  retryable: boolean;
  history: readonly HistoryItem[];
  openingReady: boolean;
  historyLoading: boolean;
  historyError: string | null;
};
export type CaveChat = Snapshot & Omit<OverlayProps, "panel" | "onPanelChange" | "onOpenRooms" | "onOpenMemory"> & {
  localSaveRetry?: boolean;
  onOpen(): void;
  onNewConversation(): void;
  discussReport(report: ReadyReport): void;
  refreshHistory(): void;
  deleteHistory(id: string): Promise<void>;
};
type Pending = { text: string; report?: ReportContext; requestId: string; payloadKey?: string; suggested?: boolean };
const EMPTY: Snapshot = {
  messages: [], draft: "", busy: false, error: null, retryable: false, remaining: null, greeting: null,
  openingReady: false, suggestions: [], history: [], historyLoading: false, historyError: null,
};
const historyError = "本机对话记录暂时不可用，请稍后再试。";
const restartWarning = "新会话尚未保存，重启后可能恢复旧对话。";
const sendErrors = {
  configuration: "服务地址配置异常，请检查应用设置。",
  "invalid-input": "这次请求无效，请检查内容后重新发送。",
  unauthorized: "请重新登录后再试。",
  cancelled: "这次请求已取消。",
  network: "网络连接失败，请检查网络后重试。",
  timeout: "等待回复超时，请稍后重试。",
  unavailable: "对话服务暂时不可用，请稍后重试。",
  "rate-limit": "发送太频繁，请稍等一下再试。",
  "quota-exceeded": "今天的次数已用完，明天再聊吧。",
  "invalid-response": "服务返回的内容格式异常，暂时无法显示。",
} as const;
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const iso = (now: number) => new Date(now).toISOString();

// An update can advance its own card by one version. All other cards must
// still be present in the current account's authorized selection unchanged.
function stillAllowed(sent: MemoryContext, fresh: MemoryContext[], proposal?: MemoryProposal) {
  const next = fresh.find(it => it.id === sent.id && it.aiEnabled);
  if (!next || next.title !== sent.title || next.category !== sent.category ||
    next.people.length !== sent.people.length || !next.people.every((name, i) => name === sent.people[i])) return false;
  if (next.version === sent.version) return next.summary === sent.summary;
  return proposal?.kind === "update" && proposal.id === sent.id && next.version === sent.version + 1
    && next.summary === proposal.summary;
}

// One store per authorized scope. A new account never observes the previous
// account's snapshot, even during the render preceding layout effect cleanup.
function createRuntime(
  repository: AssistantHistoryRepository | null | undefined, accountId: string | null | undefined,
  options: () => CaveChatOptions,
) {
  const store = repository && accountId ? createCaveHistory(repository, accountId) : null;
  let snapshot = { ...EMPTY, historyLoading: Boolean(store), unsavedStart: false };
  let pendingStart: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  let mounted = false;
  let epoch = 0;
  let opened = false;
  let openQueued = false;
  let queued: Pending | null = null;
  let retry: Pending | null = null;
  let suggestedDraft: string | null = null;
  // The next request and its retries get a brief factual hint only.
  // Never persist the hint or replay the sensitive turn.
  let safetyHint: ChatMessage | null = null;
  let session: LocalSession | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let midnight: ReturnType<typeof setTimeout> | undefined;
  let sending: AbortController | null = null;
  let checking: AbortController | null = null;
  let lastUsage: ChatUsage | null = null;
  let foreground = false;
  let deviceZone: string | undefined;
  let revision = 0;

  function invalidateLinks() {
    revision++;
    // Even a reply without visible citations may have drawn on a memory.
    if (!session?.messages.some(line => line.links?.length)) {
      if (snapshot.suggestions.length) publish({ suggestions: [] });
      return;
    }
    const messages = session.messages.map(({ id, role, text, createdAt, replay }) => (
      { id, role, text, createdAt, replay }
    ));
    session = { ...session, messages };
    publish({ messages, suggestions: [], history: snapshot.history.map(row => row.id === session?.id ? { ...row, messages } : row) });
  }

  function publish(change: Partial<typeof snapshot>) {
    // A retry applies only to the specific send error that enabled it.
    const retryable = change.error === undefined ? snapshot.retryable : change.retryable === true;
    const suggestions = change.error || change.busy ? [] : change.suggestions ?? snapshot.suggestions;
    snapshot = { ...snapshot, ...change, retryable, suggestions };
    listeners.forEach(listener => listener());
  }

  function stopSession(openingReady = snapshot.openingReady) {
    clearTimeout(timer);
    sending?.abort();
    sending = null;
    session = retry = queued = null;
    suggestedDraft = null;
    safetyHint = null;
    publish({ openingReady, messages: [], suggestions: [], draft: "", busy: false, error: null });
  }

  // Both a blank marker and a subsequent session save replace the old pointer.
  // Only the latest write in this account can signal success or failure.
  function watchStart(write: Promise<void>) {
    pendingStart = write;
    void write.then(() => {
      if (pendingStart !== write) return;
      pendingStart = null;
      if (snapshot.unsavedStart) publish({ unsavedStart: false });
    }, () => {
      if (pendingStart === write) publish({ unsavedStart: true, suggestions: [] });
    });
  }

  function retrySave() {
    if (!mounted || !store || sending || !snapshot.unsavedStart) return;
    checkExpiry();
    watchStart(session ? store.save(session) : store.startNew());
  }

  function onNewConversation() {
    if (!mounted || !store || sending) return;
    const previousId = session?.id;
    opened = true;
    openQueued = false;
    // An explicit reset rules out a pending restore, so local prompts are safe immediately.
    stopSession(true);
    watchStart(store.startNew(previousId));
  }

  function reset() {
    epoch++;
    pendingStart = null;
    checking?.abort();
    checking = null;
    clearTimeout(midnight);
    lastUsage = null;
    opened = openQueued = false;
    stopSession();
    publish({ ...EMPTY, unsavedStart: false });
  }

  function checkExpiry() {
    clearTimeout(timer);
    if (!session) return;
    const elapsed = Date.now() - session.lastActivityAt;
    if (elapsed < 0 || elapsed >= CHAT_SESSION_IDLE_MS) {
      const generation = epoch;
      void store?.expire(session.id).catch(() => {
        if (epoch === generation) publish({ historyError });
      });
      stopSession();
    } else timer = setTimeout(checkExpiry, CHAT_SESSION_IDLE_MS - elapsed);
  }

  function save(next: LocalSession, suggestions: readonly string[] = []) {
    session = next;
    checkExpiry();
    if (!session) return;
    const item = {
      id: next.id, updatedAt: iso(next.lastActivityAt),
      messages: next.messages.map(({ id, role, text }) => ({ id, role, text })),
      title: next.messages.find(line => line.role === "user")?.text.slice(0, 40) || "与内界 AI 的对话",
    };
    // Suggestions are transient UI state, never part of the local session or the model's history.
    publish({ messages: next.messages, suggestions, history: [item, ...snapshot.history.filter(row => row.id !== item.id)] });
    if (!store) return;
    if (pendingStart) return watchStart(store.save(next));
    const generation = epoch;
    void store.save(next).catch(() => {
      if (epoch === generation) publish({ historyError });
    });
  }

  function append(role: "user" | "assistant", text: string) {
    const now = Date.now();
    save({
      id: session?.id ?? randomUUID(), lastActivityAt: now,
      messages: [...(session?.messages ?? []), {
        id: randomUUID(), role, text, createdAt: iso(now), replay: false,
      }],
    });
  }

  function recordUsage(usage: ChatUsage) {
    if (lastUsage && Date.parse(lastUsage.measuredAt) > Date.parse(usage.measuredAt)) return;
    lastUsage = usage;
    publish({ remaining: usage.limit - usage.used });
    clearTimeout(midnight);
    const delay = Date.parse(usage.resetsAt) - Date.now();
    if (delay > 0) midnight = setTimeout(() => {
      lastUsage = null;
      publish({ remaining: null });
      if (foreground) void refreshUsage(false);
    }, delay);
  }

  async function refreshUsage(greet: boolean) {
    checking?.abort();
    const operation = checking = new AbortController();
    const zone = timeZone();
    const client = createCaveClient(options());
    try {
      const usage = await client.usage(zone, operation.signal);
      if (checking !== operation) return;
      deviceZone = zone;
      recordUsage(usage);
      if (!greet || !foreground || snapshot.greeting || sending || !canGreet(lastUsage ?? usage, Date.now())) return;
      const reply = await client.send({
        kind: "greeting", consent: true, contractVersion: "2", requestId: randomUUID(),
        timeZone: zone, sessionId: randomUUID(), messages: [], memories: [],
      }, operation.signal);
      if (checking !== operation) return;
      recordUsage(reply.usage);
      if (reply.status === "ok" && foreground) publish({ greeting: "想聊聊吗？我在这里。" });
    } catch {
      // A failed background check must never manufacture a greeting or a balance.
    } finally {
      if (checking === operation) checking = null;
    }
  }

  function dismiss() {
    checking?.abort();
    checking = null;
    publish({ greeting: null });
  }

  function onOpen() {
    if (!mounted) return;
    dismiss();
    checkExpiry();
    if (!lastUsage || snapshot.remaining === null || deviceZone !== timeZone() || Date.now() >= Date.parse(lastUsage.resetsAt)) {
      void refreshUsage(false);
    }
    if (snapshot.historyLoading) { openQueued = true; return; }
    if (opened) return;
    opened = true;
    const generation = epoch;
    void store?.markOpened().catch(() => {
      if (epoch === generation) publish({ historyError });
    });
    const { displayName, addressPreference } = options();
    append("assistant", introduction(displayName?.trim().slice(0, 96), addressPreference));
  }

  async function perform(pending: Pending) {
    if (!session || sending) return;
    const operation = sending = new AbortController();
    const { text, report, requestId } = pending;
    const { selectMemories, applyProposal, displayName, addressPreference = "妳" } = options();
    const nickname = displayName?.trim().slice(0, 96) || addressPreference;
    const base = {
      consent: true, contractVersion: "2", requestId, sessionId: session.id, includeSuggestions: true,
      timeZone: timeZone(), nickname, addressPreference,
    } as const;
    const request: ChatRequest = report
      ? { ...base, memories: [], kind: "report", messages: [], reportContext: report, extractMemory: false }
      : { ...base, memories: [], kind: "chat", messages: safetyHint
          ? [safetyHint, ...requestMessages(session).slice(-1)] : requestMessages(session),
          extractMemory: Boolean(applyProposal) && !pending.suggested && !isChoiceOnly(text) && canExtractMemory(text) };
    retry = pending;
    publish({ busy: true, error: null });
    let sent: MemoryContext[] = [];
    let requestRevision = revision;
    let changed = false;
    const current = () => {
      if (sending !== operation) return false;
      checkExpiry();
      return sending === operation;
    };
    try {
      const reply = await createCaveClient(options()).send(request, operation.signal, async () => {
        const selectedAt = revision;
        if (!report && selectMemories) sent = await selectMemories(text);
        if (!current()) throw new CaveClientError("cancelled");
        // The gateway rejects a different body under the same idempotency key.
        // Store only identifiers and versions, never a second copy of memory text.
        const key = JSON.stringify([base.timeZone, nickname, addressPreference, request.extractMemory, sent.map(m => [m.id, m.version])]);
        if (revision !== selectedAt || (pending.payloadKey && pending.payloadKey !== key) ||
            (request.extractMemory && !options().applyProposal)) {
          changed = true;
          throw new CaveClientError("cancelled");
        }
        pending.payloadKey = key;
        requestRevision = selectedAt;
        return sent;
      });
      if (!current()) return;
      recordUsage(reply.usage);
      if (reply.status === "unavailable" || reply.status === "quota-exceeded") {
        if (reply.status === "quota-exceeded") retry = null;
        publish({ error: sendErrors[reply.status], retryable: retry !== null });
        return;
      }
      const links: MemoryLink[] = [];
      const checkedAt = revision;
      let canSuggest = requestRevision === checkedAt;
      if (sent.length) {
        const fresh = await options().selectMemories?.(text) ?? [];
        if (!current()) return;
        if (requestRevision !== checkedAt || checkedAt !== revision || !sent.every(card => stillAllowed(card, fresh))) {
          retry = null;
          publish({ error: "记忆权限或内容已变化，请重新发送。" });
          return;
        }
        canSuggest = true;
        for (const ref of reply.references) {
          const card = fresh.find(it => it.id === ref.id && it.version === ref.version);
          if (card) links.push({ id: card.id, title: card.title, kind: "reference" });
        }
      }
      // Failed permission reads can retry the same request. Once extraction
      // starts, never apply a proposal a second time.
      retry = null;
      const proposal = reply.proposal;
      if (proposal && applyProposal && options().applyProposal && request.extractMemory && !report) {
        let created: MemoryLink | null = null;
        try {
          created = await applyProposal(proposal, sent, text);
        } catch {
          // A failed optional extraction must not retry a billed conversation.
          if (current()) publish({ historyError: "这次记忆未能保存。" });
        }
        if (!current()) return;
        // Applying a proposal can race a deletion, revocation or manual edit.
        const appliedAt = revision;
        if (sent.length || appliedAt !== checkedAt) {
          const fresh = await options().selectMemories?.(text).catch(() => []) ?? [];
          if (!current()) return;
          if (sent.length && (appliedAt !== revision || !sent.every(card => stillAllowed(card, fresh, proposal)))) {
            publish({ error: "记忆权限或内容已变化，请重新发送。" });
            return;
          }
          // Stale references must not point at a newer version. A creation
          // notification is valid only while its new card is still accessible.
          if (revision !== checkedAt || !sent.every(card => stillAllowed(card, fresh))) links.length = 0;
          const latest = fresh.find(it => it.id === created?.id && it.aiEnabled);
          if (appliedAt !== revision || !latest || latest.title !== created?.title) created = null;
          // Our own mutation can notify subscribers. Only retain its follow-ups
          // once we have verified the corresponding card is still authorized.
          if (revision !== checkedAt) canSuggest = proposal.kind === "update" || created?.kind === "created";
        }
        if (created?.kind === "created") links.push(created);
      }
      const replay = !sent.length && !reply.proposal && !pending.suggested && reply.status === "ok" && !reply.deliveryKind;
      const now = Date.now();
      const messages = session.messages.slice();
      // The report button is not user testimony. Leave its placeholder as a
      // boundary so only the assistant's analysis starts the follow-up window.
      if (!report) messages[messages.length - 1] = { ...messages[messages.length - 1]!, replay };
      const id = randomUUID();
      const hint = reply.deliveryKind === "crisis" ? "上一轮涉及即时人身危险，已提供安全支持。"
        : reply.status === "blocked" || reply.deliveryKind === "mixed" ? "上一轮涉及危险协助请求，未提供危险方法。" : null;
      safetyHint = hint ? { id, role: "assistant", sessionId: session.id, content: hint, createdAt: iso(now) } : null;
      messages.push({
        id, role: "assistant", text: report ? reportAnalysis(reply.message, report) : reply.message,
        createdAt: iso(now), replay,
        ...(links.length ? { links } : {}),
      });
      save({ id: session.id, lastActivityAt: now, messages },
        reply.status === "ok" && canSuggest && !snapshot.error && !queued ? reply.suggestions : []);
    } catch (error) {
      if (!current()) return;
      if (changed) {
        retry = null;
        publish({ error: "发送条件已变化，请重新发送。" });
        return;
      }
      const code = error instanceof CaveClientError ? error.code : null;
      if (code === "already-submitted") {
        retry = null;
        publish({ error: "这条请求已提交或正在处理，请勿重复发送。", remaining: null });
        void refreshUsage(false);
        return;
      }
      if (code === "unsafe-context") {
        retry = null;
        invalidateLinks();
        publish({ error: "本次使用的记忆暂时不可用，请检查记忆权限和同步状态。" });
        return;
      }
      if (code !== "network" && code !== "rate-limit" && code !== "timeout" && code !== "unavailable" && code !== null) {
        retry = null;
      }
      publish({
        retryable: retry !== null,
        error: code ? sendErrors[code] : "暂时无法核对记忆权限，请稍后重试。",
      });
    } finally {
      if (sending === operation) {
        sending = null;
        publish({ busy: false });
        flush();
      }
    }
  }

  function submit(pending: Pending) {
    if (!mounted) return;
    if (snapshot.historyLoading || sending) {
      if (!queued && (!sending || (pending.report && !retry?.report))) queued = pending;
      if (queued && snapshot.suggestions.length) publish({ suggestions: [] });
      return;
    }
    checkExpiry();
    if (!opened) onOpen();
    if (!pending.report) {
      suggestedDraft = null;
      publish({ draft: "" });
    }
    append("user", pending.text);
    void perform(pending);
  }

  function flush() {
    if (openQueued) { openQueued = false; onOpen(); }
    const waiting = queued;
    queued = null;
    if (waiting) submit(waiting);
  }

  function readHistory(restoreSession: boolean) {
    if (!mounted || !store || (!restoreSession && snapshot.historyLoading)) return;
    const generation = epoch;
    publish({ historyLoading: true, historyError: null });
    void store.load(Date.now()).then(loaded => {
      if (generation !== epoch) return;
      // Only startup can restore a session. An archive refresh may finish after
      // a reply was received but before its queued save reached the repository.
      // Starting a blank conversation during startup supersedes this restore.
      if (restoreSession && !opened) session = loaded.active;
      opened ||= loaded.opened;
      const live = snapshot.history.find(row => row.id === session?.id);
      const history = live ? [live, ...loaded.history.filter(row => row.id !== live.id)] : loaded.history;
      checkExpiry();
      publish({ history, historyLoading: false, openingReady: true, messages: session?.messages ?? [] });
      flush();
    }).catch(() => {
      if (generation !== epoch) return;
      publish({ historyError, historyLoading: false, openingReady: true });
      flush();
    });
  }

  function start() {
    if (!store) return;
    mounted = true;
    epoch++;
    const unsubscribe = store.subscribeToClear(reset);
    readHistory(true);

    let backgroundAt: number | null = null;
    let activated = false;
    function onChange(state: AppStateStatus) {
      foreground = state === "active";
      if (state === "background") backgroundAt ??= Date.now();
      if (!foreground) return;
      checkExpiry();
      const launch = !activated || (backgroundAt !== null && Date.now() - backgroundAt >= 30_000);
      activated = true;
      backgroundAt = null;
      if (launch || (lastUsage && deviceZone !== timeZone())) void refreshUsage(launch);
    }
    const subscription = AppState.addEventListener("change", onChange);
    onChange(AppState.currentState);
    return () => {
      mounted = false;
      unsubscribe();
      subscription.remove();
      reset();
    };
  }

  async function deleteHistory(id: string) {
    if (!mounted || !store || !snapshot.history.some(row => row.id === id)) return;
    if (session?.id === id) stopSession();
    const generation = epoch;
    try {
      await store.delete(id);
      if (generation === epoch) publish({ history: snapshot.history.filter(row => row.id !== id) });
    } catch {
      if (generation === epoch) publish({ historyError });
      throw new Error("history-delete-failed");
    }
  }

  return {
    start, read: () => snapshot, invalidateLinks, retrySave,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    actions: {
      onOpen, deleteHistory, onDismissGreeting: dismiss,
      onNewConversation,
      refreshHistory() { readHistory(false); },
      onDraftChange(draft: string, source?: "suggestion") {
        if (!mounted) return;
        checkExpiry();
        if (source === "suggestion") suggestedDraft = draft.trim();
        else if (!draft.trim()) suggestedDraft = null;
        publish({ draft });
      },
      onSend(value: string) {
        const text = value.trim();
        if (!text || !mounted) return;
        if (text.length > 2000) { publish({ error: "请将消息缩短至 2000 字以内。" }); return; }
        const suggested = snapshot.suggestions.includes(text) || Boolean(suggestedDraft && text.includes(suggestedDraft));
        submit({ text, suggested, requestId: randomUUID() });
      },
      onRetry() {
        if (!mounted || sending || snapshot.unsavedStart) return;
        checkExpiry();
        if (snapshot.retryable && retry) void perform(retry);
      },
      discussReport(report: ReadyReport) {
        if (!mounted) return;
        const context = publicReport(report);
        if (!context.success) { publish({ error: "暂时无法读取这份共同报告。" }); return; }
        onOpen();
        submit({ text: "聊一聊这份共同报告", report: context.data, requestId: randomUUID() });
      },
    },
  };
}

export function useCaveChat(options: CaveChatOptions): CaveChat {
  const latest = useRef(options);
  useLayoutEffect(() => { latest.current = options; });
  const { accountId, enabled, historyRepository, baseUrl } = options;
  const runtime = useMemo(() => createRuntime(
    enabled ? historyRepository : null, accountId, () => latest.current,
    // Switching gateways must also invalidate outstanding requests and credentials.
  ), [enabled, accountId, historyRepository, baseUrl]);
  useLayoutEffect(runtime.start, [runtime]);
  const { subscribeMemories } = options;
  useLayoutEffect(() => {
    if (enabled && accountId && historyRepository) return subscribeMemories?.(runtime.invalidateLinks);
  }, [enabled, accountId, historyRepository, runtime, subscribeMemories]);
  const { unsavedStart, ...snapshot } = useSyncExternalStore(runtime.subscribe, runtime.read, runtime.read);
  // Local recovery takes precedence over any send retry. Never submit a message
  // when the user is responding to a storage warning.
  if (unsavedStart) return {
    ...snapshot, ...runtime.actions, historyError: snapshot.historyError ?? restartWarning,
    error: (snapshot.error ? snapshot.error + "\n" : "") + restartWarning + "下方重试仅保存本机记录，不会重发消息。",
    localSaveRetry: true, retryable: true, onRetry: runtime.retrySave, suggestions: [],
  };
  return { ...snapshot, ...runtime.actions };
}
