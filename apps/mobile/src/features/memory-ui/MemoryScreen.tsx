import { useFocusEffect } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { BackHandler, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTheme } from "../../core/design/theme-provider";
import { Button } from "../../core/ui/Button";
import { useScreenBottomPadding } from "../../core/ui/Screen";
import { LoadingStatus } from "../../core/ui/LoadingStatus";
import { StatusBanner } from "../../core/ui/StatusBanner";
import { HelpText, PageHeader } from "../../core/ui/page-header";
import { useCaveLibrary, type Library } from "../cave-bridge";
import { MemoryDetail } from "./MemoryDetail";
import { MemoryHistory } from "./MemoryHistory";
import { MemoryList, type MemoryFilters } from "./MemoryList";

type GateProps = {
  onBack: () => void;
  loading?: boolean;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function MemoryGate({ onBack, loading, message, actionLabel, onAction }: GateProps) {
  const theme = useTheme();
  const paddingBottom = useScreenBottomPadding(112, true);
  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.color.background }}>
    <ScrollView contentContainerStyle={{
      alignSelf: "center", maxWidth: theme.size.readableContentMax, width: "100%",
      gap: theme.space.md, paddingTop: theme.space.md, paddingHorizontal: theme.space.lg, paddingBottom,
    }}>
      <PageHeader title="记忆卡片" onBack={onBack} />
      {loading ? <LoadingStatus message="正在读取记忆…" /> : null}
      {message ? <HelpText>{message}</HelpText> : null}
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} /> : null}
    </ScrollView>
  </SafeAreaView>;
}

type ScreenProps = { initialId: string | null; onBack: () => void };

export function MemoryScreen({ initialId, onBack }: ScreenProps) {
  const library = useCaveLibrary();
  if (!library) return <MemoryGate onBack={onBack} message="记忆卡片暂不可用，请稍后再试。" />;
  return <LibraryPages key={initialId ?? ""} library={library} initialId={initialId} onBack={onBack} />;
}

type Page = { kind: "list" } | { kind: "memory"; id: string } | { kind: "history"; id: string | null };

function LibraryPages({ library, initialId, onBack }: ScreenProps & { library: Library }) {
  const theme = useTheme();
  const [filters, setFilters] = useState<MemoryFilters>({ category: "全部", query: "" });
  const [page, setPage] = useState<Page>(initialId ? { kind: "memory", id: initialId } : { kind: "list" });
  const back = useCallback(() => {
    if (page.kind === "list") {
      onBack();
      return;
    }
    // Ignore late delete completions after the user has moved to a different page.
    setPage(current => current !== page ? current : page.kind === "history" && page.id !== null
      ? { kind: "history", id: null }
      : { kind: "list" });
  }, [onBack, page]);
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => listener.remove();
  }, [back]));

  const { loading, error, syncNotice, memories, history } = library;
  if (!memories.length && !history.length) {
    if (loading) return <MemoryGate loading onBack={back} />;
    if (error) return <MemoryGate message="暂时无法读取记忆和对话。" actionLabel="重试" onAction={library.refresh} onBack={back} />;
  }

  let content: ReactNode;
  if (page.kind === "history") {
    if (page.id !== null && !history.some(item => item.id === page.id)) {
      if (loading) return <MemoryGate loading onBack={back} />;
      // The provider can remove a transcript independently, before a delete resolves.
      setPage({ kind: "history", id: null });
      return null;
    }
    content = <MemoryHistory history={history} selectedId={page.id}
      onSelect={id => setPage({ kind: "history", id })} onBack={back}
      deleteHistory={async id => {
        await library.deleteHistory(id);
        back();
      }} />;
  } else if (page.kind === "memory") {
    const memory = memories.find(item => item.id === page.id);
    if (!memory) return loading
      ? <MemoryGate loading onBack={back} />
      : <MemoryGate onBack={back} message="暂时找不到这张记忆卡片。" actionLabel="重新加载" onAction={library.refresh} />;
    content = <MemoryDetail key={memory.id} memory={memory} updateMemory={library.updateMemory}
      conflicts={library.conflicts} discardConflict={library.discardConflict}
      deleteMemory={async (id, revision) => {
        await library.deleteMemory(id, revision);
        // The subscription may have removed the mounted detail before this resolves.
        back();
      }} onBack={back} />;
  } else {
    content = <MemoryList memories={memories} onSelect={id => setPage({ kind: "memory", id })}
      filters={filters} onFiltersChange={setFilters} onBack={back} onHistory={() => setPage({ kind: "history", id: null })} />;
  }

  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.color.background }}>
    <View style={{ flex: 1, alignSelf: "center", maxWidth: theme.size.readableContentMax, width: "100%" }}>
      {loading ? <LoadingStatus message="正在刷新…" /> : error || syncNotice ? (
        <ScrollView style={{ flexGrow: 0, maxHeight: "30%" }} contentContainerStyle={{ paddingHorizontal: theme.space.lg }}>
          {error
            ? <StatusBanner variant="error" message="刷新失败，当前显示本机内容。" actionLabel="重试" onAction={library.refresh} />
            : syncNotice ? <StatusBanner variant="info" message={syncNotice}
              {...(library.conflicts?.length ? {} : { actionLabel: "重试同步", onAction: library.refresh })} /> : null}
        </ScrollView>
      ) : null}
      {content}
    </View>
  </SafeAreaView>;
}
