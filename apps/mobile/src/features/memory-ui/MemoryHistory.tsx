import { useMemo, useRef, useState } from "react";
import { FlatList, Text, View } from "react-native";

import { useTheme } from "../../core/design/theme-provider";
import { useScreenBottomPadding } from "../../core/ui/Screen";
import { Button } from "../../core/ui/Button";
import { EmptyState } from "../../core/ui/EmptyState";
import { ActionRow } from "../../core/ui/action-row";
import { BottomSheet } from "../../core/ui/bottom-sheet";
import { HelpText, PageHeader } from "../../core/ui/page-header";
import { TextAction } from "../../core/ui/text-action";
import type { HistoryItem, Library } from "../cave-bridge";
import { formatMemoryDate } from "./MemoryListDate";

type HistoryProps = Pick<Library, "history" | "deleteHistory"> & {
  selectedId: string | null;
  onSelect: (id: string) => void;
  onBack: () => void;
};

export function MemoryHistory({ history, selectedId, onSelect, onBack, deleteHistory }: HistoryProps) {
  const theme = useTheme();
  const paddingBottom = useScreenBottomPadding(112, true);
  const sorted = useMemo(() => [...history].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), [history]);
  const item = selectedId === null ? null : history.find(entry => entry.id === selectedId);
  if (item) return <Transcript key={item.id} entry={item} onBack={onBack} deleteHistory={deleteHistory} />;

  return <FlatList
    contentContainerStyle={{ gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingTop: theme.space.md, paddingBottom }}
    data={sorted}
    keyExtractor={entry => entry.id}
    ListHeaderComponent={<View style={{ gap: theme.space.sm }}>
      <PageHeader title="完整对话" onBack={onBack} />
      <HelpText>这里的对话仅保存在本机，可以查看或删除。</HelpText>
    </View>}
    ListEmptyComponent={<EmptyState title="暂无对话" message="本机还没有保存过对话。" />}
    renderItem={({ item: entry }) => <ActionRow title={entry.title || "未命名对话"}
      subtitle={formatMemoryDate(entry.updatedAt)} onPress={() => onSelect(entry.id)} />}
  />;
}

function Transcript({ entry, onBack, deleteHistory }: Pick<HistoryProps, "onBack" | "deleteHistory"> & { entry: HistoryItem }) {
  const theme = useTheme();
  const paddingBottom = useScreenBottomPadding(112, true);
  const trigger = useRef<View>(null);
  const pending = useRef(false);
  const [status, setStatus] = useState<"idle" | "confirm" | "deleting" | "failed">("idle");
  const remove = async () => {
    if (pending.current) return;
    pending.current = true;
    setStatus("deleting");
    try {
      await deleteHistory(entry.id);
    } catch {
      pending.current = false;
      setStatus("failed");
    }
  };

  return <>
    <FlatList
      contentContainerStyle={{ gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingTop: theme.space.md, paddingBottom }}
      data={entry.messages}
      keyExtractor={message => message.id}
      ListHeaderComponent={<View style={{ gap: theme.space.sm }}>
        <PageHeader title="对话记录" onBack={onBack}
          actions={<TextAction ref={trigger} label="删除" accessibilityLabel="删除对话" onPress={() => setStatus("confirm")} />} />
        <Text selectable style={{ ...theme.typography.heading, color: theme.color.text }}>{entry.title || "未命名对话"}</Text>
        <Text style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>{formatMemoryDate(entry.updatedAt)} · 只读</Text>
      </View>}
      ListEmptyComponent={<EmptyState title="暂无消息" message="这段对话没有保存消息。" />}
      renderItem={({ item }) => {
        const mine = item.role === "user";
        return <View style={{
          alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "94%", gap: theme.space.xs,
          backgroundColor: mine ? theme.color.surfaceAccent : theme.color.surface,
          borderRadius: theme.radius.control, padding: theme.space.md,
        }}>
          <Text style={{ ...theme.typography.caption, color: theme.color.primary }}>{mine ? "我" : "CAVE"}</Text>
          <Text selectable style={{ ...theme.typography.body, color: theme.color.text }}>{item.text}</Text>
        </View>;
      }}
    />
    <BottomSheet title="删除这段对话？" visible={status !== "idle"} returnFocusRef={trigger}
      dismissible={status !== "deleting"} onClose={() => setStatus("idle")}>
      <HelpText>删除后，本机上的这段对话无法恢复。已生成的记忆卡片会保留。</HelpText>
      {status === "failed" ? <Text accessibilityRole="alert" style={{ ...theme.typography.body, color: theme.color.danger }}>
        删除失败，请稍后重试。
      </Text> : null}
      <Button label="确认删除" loading={status === "deleting"} loadingLabel="正在删除…" onPress={() => { void remove(); }} />
      <TextAction label="取消" disabled={status === "deleting"} onPress={() => setStatus("idle")} />
    </BottomSheet>
  </>;
}
