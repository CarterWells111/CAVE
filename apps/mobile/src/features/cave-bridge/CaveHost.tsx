import { randomUUID } from "expo-crypto";
import { usePathname } from "expo-router";
import { type PropsWithChildren, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { getGatewayUrl } from "../../config/gateway";
import { ScreenBottomClearance } from "../../core/ui/Screen";
import { DEFAULT_ACCOUNT_DISPLAY_NAME } from "../account/domain/account-profile";
import { useEffectiveAddressPreference, useOptionalAccountPreferences } from "../account/runtime/AccountPreferencesProvider";
import { useAccountProfile } from "../account/runtime/AccountProfileProvider";
import { useAuth } from "../auth/runtime/AuthProvider";
import { useCaveChat } from "../cave-ai-runtime";
import { CaveAiOverlay } from "../cave-ai-ui";
import { useAdultDeclaration, useOptionalJourneyRuntime } from "../journey/runtime/JourneyRuntimeProvider";
import { createMemoryStore, type MemoryStoreOptions } from "../memory-storage";
import { JourneyMapAccessContext, useJourneyMapAccess } from "../shell/ui/use-journey-map-access";
import { CaveActionsContext, CaveLibraryContext, type Library } from "./index";
import { createMemoryLibrary } from "./memory-library";
import { useOverlayNavigation } from "./use-overlay-navigation";

type Handle = ReturnType<typeof createMemoryLibrary>;
const noSubscription = () => () => {};
const noSnapshot = () => null;

// Personalize locally without ever putting names or memory text on the public bubble.
function greetingFor(path: string, memories: Library["memories"], fallback: string) {
  if (path.startsWith("/explore/") || path.startsWith("/journey/")) {
    return "刚才读到的内容里，有什么想聊聊的吗？";
  }
  const hour = new Date().getHours();
  const hello = hour < 6 ? "还醒着呀。" : hour < 12 ? "早上好。" : hour < 18 ? "下午好。" : "晚上好。";
  if (memories.some(item => item.aiEnabled)) return hello + "想接着聊，还是从今天的事说起？";
  return hour < 6 ? fallback : hello + "今天想从哪件事聊起？";
}

function useAccountLibrary(options: MemoryStoreOptions | null) {
  const [binding, setBinding] = useState<{ scope: MemoryStoreOptions; handle: Handle }>();
  useLayoutEffect(() => {
    if (!options) {
      setBinding(undefined);
      return;
    }
    const handle = createMemoryLibrary(options.accountId, createMemoryStore(options), randomUUID);
    setBinding({ scope: options, handle });
    handle.refresh();
    const sub = AppState.addEventListener("change", state => {
      if (state === "active") handle.refresh();
    });
    return () => {
      sub.remove();
      handle.dispose();
    };
  }, [options]);
  const handle = options && options === binding?.scope ? binding.handle : null;
  const snapshot = useSyncExternalStore(handle?.subscribe ?? noSubscription, handle?.read ?? noSnapshot, noSnapshot);
  return { handle, snapshot };
}

// The router remains mounted across auth changes. Provider values are scoped
// independently so a newly selected account never sees the preceding snapshot.
export function CaveHost({ children, blocked }: PropsWithChildren<{ blocked: boolean }>) {
  const { accountId, getAssistantAccessToken, status } = useAuth();
  const adult = useAdultDeclaration();
  const runtime = useOptionalJourneyRuntime();
  const profile = useAccountProfile();
  const path = usePathname();
  const preferences = useOptionalAccountPreferences();
  const addressPreference = useEffectiveAddressPreference();
  const access = useJourneyMapAccess(runtime);
  const authorized = !blocked && adult.status === "authorized";
  const ready = authorized && access.status === "ready";
  const candidate = authorized && accountId && runtime &&
    (status === "signedIn" || status === "offline") ? accountId : null;
  // Wait for the initial age decision, without losing a draft on routine foreground refresh.
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const pending = access.status === "loading" || preferences && (!preferences.ready || preferences.syncStatus === "pending"
    || preferences.syncStatus === "syncing");
  // Clearing a finished draft briefly needs a legacy-completion read. Keep an
  // existing session dormant during that read, never initialize a new one.
  const owner = pending ? (confirmed === candidate && (ready || access.status === "loading") ? candidate : null)
    : ready ? candidate : null;
  useLayoutEffect(() => setConfirmed(owner), [owner]);
  const permitted = useRef<string | null>(null);
  useLayoutEffect(() => {
    permitted.current = pending ? null : owner;
    return () => { permitted.current = null; };
  }, [owner, pending]);
  const tokenFor = useCallback(async (id: string) => {
    if (permitted.current !== id) throw new Error("access-pending");
    const token = await getAssistantAccessToken(id);
    if (permitted.current !== id) throw new Error("access-pending");
    return token;
  }, [getAssistantAccessToken]);
  const baseUrl = getGatewayUrl();
  const persistence = runtime?.memoryPersistence;
  const options = useMemo(() => owner && persistence ? {
    accountId: owner, persistence, baseUrl, getAccessToken: tokenFor,
  } : null, [baseUrl, tokenFor, owner, persistence]);
  const { handle, snapshot } = useAccountLibrary(options);
  const name = profile.accountId === owner ? profile.profile?.displayName.trim() : undefined;
  const chat = useCaveChat({
    enabled: !!owner, accountId: owner, historyRepository: runtime?.assistantHistory,
    displayName: name === DEFAULT_ACCOUNT_DISPLAY_NAME ? undefined : name,
    addressPreference,
    baseUrl,
    getAccessToken: async () => {
      if (!owner) throw new Error("signed-out");
      return tokenFor(owner);
    },
    ...(handle ? {
      subscribeMemories: handle.subscribeMemories,
      selectMemories: handle.selectMemories,
      applyProposal: handle.applyProposal,
    } : {}),
  });
  const [awaitingName, setAwaitingName] = useState<string | null>(null);
  const { actions, navigation, hidden } = useOverlayNavigation(owner, () => {
    if (profile.status === "loading") setAwaitingName(owner);
    else chat.onOpen();
  }, chat.discussReport, !!pending, profile.status === "loading");
  useLayoutEffect(() => {
    if (!awaitingName) return;
    if (owner !== awaitingName || navigation.panel === "closed") setAwaitingName(null);
    else if (profile.status !== "loading") {
      setAwaitingName(null);
      chat.onOpen();
    }
  }, [awaitingName, owner, navigation.panel, profile.status, chat.onOpen]);
  const { history, historyError, historyLoading, deleteHistory, refreshHistory } = chat;
  const [launcherHeight, setLauncherHeight] = useState(56);
  const library = useMemo<Library | null>(() => handle && snapshot ? {
    ...snapshot, history, deleteHistory,
    refresh: () => {
      handle.refresh();
      if (historyError) refreshHistory();
    },
    deleteMemory: handle.deleteMemory,
    updateMemory: handle.updateMemory,
    discardConflict: handle.discardConflict,
    loading: snapshot.loading || historyLoading,
    error: snapshot.error ?? historyError,
    syncNotice: snapshot.conflicts?.length ? "有不同版本的记忆，请打开详情核对。" : snapshot.syncNotice,
  } : null, [handle, snapshot, history, deleteHistory, historyLoading, historyError, refreshHistory]);

  return <CaveActionsContext.Provider value={actions}>
    <CaveLibraryContext.Provider value={library}>
      <ScreenBottomClearance.Provider value={hidden || !ready ? 0 : launcherHeight + 32}>
        <JourneyMapAccessContext.Provider value={access}>{children}</JourneyMapAccessContext.Provider>
      </ScreenBottomClearance.Provider>
      {!hidden && ready && <CaveAiOverlay
        onLauncherHeight={setLauncherHeight}
        {...navigation}
        messages={chat.messages}
        openingReady={chat.openingReady}
        draft={chat.draft}
        onDraftChange={chat.onDraftChange}
        onSend={text => { if (owner && permitted.current === owner) chat.onSend(text); }}
        onNewConversation={() => { if (owner && permitted.current === owner) chat.onNewConversation(); }}
        onRetry={() => { if (owner && permitted.current === owner) chat.onRetry(); }}
        retryable={chat.retryable}
        localSaveRetry={chat.localSaveRetry === true}
        busy={chat.busy || !!pending || profile.status === "loading"}
        error={chat.error}
        suggestions={chat.suggestions}
        greeting={!pending && chat.greeting ? greetingFor(path, library?.memories ?? [], chat.greeting) : null}
        onDismissGreeting={chat.onDismissGreeting}
        remaining={chat.remaining}
      />}
    </CaveLibraryContext.Provider>
  </CaveActionsContext.Provider>;
}
