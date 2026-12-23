import { useMemo, useState } from "react";
import { FlatList, Pressable, Text, TextInput, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../core/design/theme-provider";
import { useScreenBottomPadding } from "../../core/ui/Screen";
import { ActionRow } from "../../core/ui/action-row";
import { EmptyState } from "../../core/ui/EmptyState";
import { IconTextAction } from "../../core/ui/icon-text-action";
import { PageHeader } from "../../core/ui/page-header";
import { TextAction } from "../../core/ui/text-action";
import type { Library, MemoryView } from "../cave-bridge";
import { formatMemoryDate } from "./MemoryListDate";

const categories = ["全部", "关于我", "身体与感受", "关系", "边界与偏好", "经历", "情绪与成长"] as const;
export type MemoryFilters = Readonly<{ category: typeof categories[number]; query: string }>;
const defaults: MemoryFilters = { category: "全部", query: "" };

type MemoryListProps = {
  memories: Library["memories"];
  onSelect: (id: string) => void;
  onHistory: () => void;
  onBack: () => void;
} & (
  | { filters: MemoryFilters; onFiltersChange: (value: MemoryFilters) => void }
  | { filters?: never; onFiltersChange?: never }
);

function excerpt(text: string, keyword: RegExp): string | null {
  const match = keyword.exec(text);
  if (!match) return null;
  const before = Array.from(text.slice(0, match.index));
  const after = Array.from(text.slice(match.index + match[0].length));
  return (before.length > 20 ? "…" : "") + before.slice(-20).join("")
    + match[0]
    + after.slice(0, 20).join("") + (after.length > 20 ? "…" : "");
}

function preview(memory: MemoryView, keyword: RegExp | null) {
  if (!keyword) return memory.summary;
  const matches: string[] = [];
  if (keyword.test(memory.title)) matches.push("标题命中");
  const summary = excerpt(memory.summary, keyword);
  if (summary) matches.push(`总结 · ${summary}`);
  for (const event of memory.timeline) {
    const fragment = excerpt(event.text, keyword);
    if (fragment) {
      matches.push(`时间线 · ${formatMemoryDate(event.date)} · ${fragment}`);
      break;
    }
  }
  return matches.join("\n");
}

export function MemoryList({ memories, onSelect, onHistory, onBack, filters, onFiltersChange }: MemoryListProps) {
  const theme = useTheme();
  const paddingBottom = useScreenBottomPadding(112, true);
  const { width, fontScale } = useWindowDimensions();
  const [localFilters, setLocalFilters] = useState(defaults);
  const { category, query } = filters ?? localFilters;
  const setFilters = onFiltersChange ?? setLocalFilters;
  // Match on the original text because changing case can shift excerpt offsets.
  const keyword = useMemo(() => {
    const literal = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return literal ? new RegExp(literal, "iu") : null;
  }, [query]);
  const sorted = useMemo(() => [...memories].sort((a, b) =>
    Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), [memories]);
  const results = useMemo(() => sorted
    .filter(memory => category === "全部" || memory.category === category)
    .map(memory => ({ memory, description: preview(memory, keyword) }))
    .filter(row => !keyword || row.description), [category, keyword, sorted]);

  const history = <TextAction label="完整对话" onPress={onHistory} />;
  const compact = width < 120 + 196 * fontScale;
  return (
    <FlatList
      data={results}
      keyExtractor={row => row.memory.id}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{
        alignSelf: "center", width: "100%", maxWidth: theme.size.readableContentMax,
        paddingHorizontal: theme.space.lg, paddingTop: theme.space.md, paddingBottom,
        gap: theme.space.compact,
      }}
      ListHeaderComponent={
        <View style={{ gap: theme.space.md }}>
          {compact ? (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <IconTextAction icon="chevron-back" iconOnly label="返回" onPress={onBack} />
                {history}
              </View>
              <PageHeader title="记忆卡片" />
            </>
          ) : <PageHeader title="记忆卡片" onBack={onBack} actions={history} />}
          <View style={{
            flexDirection: "row", alignItems: "center", backgroundColor: theme.color.surface,
            borderWidth: theme.border.width, borderColor: theme.color.border, borderRadius: theme.radius.control,
          }}>
            <TextInput
              accessibilityLabel="搜索记忆卡片"
              placeholder="搜索标题、总结或时间线"
              placeholderTextColor={theme.color.textSecondary}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              spellCheck={false}
              value={query}
              onChangeText={value => setFilters({ category, query: value })}
              style={{
                ...theme.typography.body, flex: 1, minWidth: 0, color: theme.color.text,
                minHeight: theme.size.minimumTouchTarget, paddingVertical: theme.space.sm,
                paddingHorizontal: theme.space.md,
              }}
            />
            {query ? <IconTextAction icon="close" iconOnly label="清空搜索" onPress={() => setFilters({ category, query: "" })} /> : null}
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel="记忆分类" style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm }}>
            {categories.map(label => {
              const selected = label === category;
              return (
                <Pressable key={label} accessibilityRole="radio" accessibilityLabel={label}
                  accessibilityState={{ selected, checked: selected }}
                  onPress={() => setFilters({ category: label, query })}
                  style={({ pressed }) => ({
                    minHeight: theme.size.minimumTouchTarget, minWidth: theme.size.minimumTouchTarget,
                    maxWidth: "100%", justifyContent: "center", borderRadius: theme.radius.pill,
                    paddingHorizontal: theme.space.compact, paddingVertical: theme.space.sm,
                    backgroundColor: selected ? theme.color.primary : pressed ? theme.color.surfacePressed : theme.color.surface,
                  })}>
                  <Text style={{ ...theme.typography.caption, color: selected ? theme.color.onPrimary : theme.color.text }}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      }
      ListEmptyComponent={memories.length === 0
        ? <EmptyState title="还没有记忆卡片" message="聊天中形成的记忆会出现在这里，你可以随时查看和管理。" />
        : <EmptyState title="没有符合条件的记忆" message="试试其他关键词或分类。" actionLabel="重置筛选" onAction={() => setFilters(defaults)} />}
      renderItem={({ item: { memory, description } }) => {
        const metadata = [memory.category, formatMemoryDate(memory.updatedAt), !memory.aiEnabled && "已关闭 AI 查看"].filter(Boolean).join(" · ");
        return (
          <ActionRow title={memory.title} subtitle={metadata} onPress={() => onSelect(memory.id)}
            accessibilityLabel={`打开记忆，${memory.title}，${metadata}，${description}`}>
            <Text style={{ ...theme.typography.body, color: keyword ? theme.color.primary : theme.color.text }}>{description}</Text>
          </ActionRow>
        );
      }}
    />
  );
}
