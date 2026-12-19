import { memo, useEffect, useMemo, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { useTheme } from "../../../core/design/theme-provider";
import { Button } from "../../../core/ui/Button";
import { Card } from "../../../core/ui/Card";
import { EmptyState } from "../../../core/ui/EmptyState";
import { ErrorState } from "../../../core/ui/ErrorState";
import { LoadingStatus } from "../../../core/ui/LoadingStatus";
import { Screen } from "../../../core/ui/Screen";
import { SecondaryButton } from "../../../core/ui/secondary-button";
import { ActionRow } from "../../../core/ui/action-row";
import { HelpText, PageHeader } from "../../../core/ui/page-header";
import { TextAction } from "../../../core/ui/text-action";
import type { JournalService } from "../application/journal-service";
import { JOURNAL_TOPICS, journalTopicLabel, type JournalTopic } from "../domain/journal-record";
import { formatJournalDate } from "../domain/journal-date";
import type { JournalPeriodReview, JournalRecordSummary } from "../infrastructure/journal-repository";

type JournalListData = {
  service: JournalService;
  state: "loading" | "ready" | "error";
  hasDraft: boolean;
  records: readonly JournalRecordSummary[];
  reviews: readonly JournalPeriodReview[];
};

function emptyList(service: JournalService): JournalListData {
  return { service, state: "loading", hasDraft: false, records: [], reviews: [] };
}

export function JournalListScreen({ service, focusRevision = 0, onCreate, onOpen, onReview }: Readonly<{
  service: JournalService; focusRevision?: number; onCreate(): void; onOpen(id: string): void; onReview(): void;
}>) {
  const theme = useTheme();
  const [list, setList] = useState(() => emptyList(service));
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<JournalTopic | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Only a refresh of the same journal may keep its rows and search state on screen.
  if (list.service !== service) {
    setList(emptyList(service));
    setQuery("");
    setTopic(null);
  }
  useEffect(() => {
    let active = true;
    const updateDraft = (hasDraft: boolean) => {
      if (active) setList(current => current.hasDraft === hasDraft ? current : { ...current, hasDraft });
    };
    void service.loadDraft?.("new:freeform").then(
      draft => updateDraft(Boolean(draft && (draft.body.trim() || draft.title.trim() || draft.highlight.text.trim()))),
      () => updateDraft(false),
    );
    void Promise.all([service.listRecords(), service.listPeriodReviews()]).then(
      ([records, reviews]) => {
        if (!active) return;
        setList(current => ({ ...current, state: "ready", records, reviews }));
        setTopic(current => current?.startsWith("custom:") && !records.some(record => record.topics.includes(current))
          ? null : current);
      },
      () => {
        if (active) setList(current => ({ ...current, state: "error", records: [], reviews: [] }));
      },
    );
    return () => { active = false; };
  }, [service, focusRevision, attempt]);
  const { hasDraft, records, reviews, state } = list;
  const search = query.trim().toLocaleLowerCase();
  const visible = useMemo(() => {
    if (!search && topic === null) return records;
    return records.filter(record => (topic === null || record.topics.includes(topic))
      && (!search || record.title.toLocaleLowerCase().includes(search)));
  }, [search, records, topic]);
  const retry = () => {
    setList(current => ({ ...current, state: "loading" }));
    setAttempt(current => current + 1);
  };
  return <Screen testID="journal-list-screen">
    <PageHeader title="内界手记" help={<HelpText>记下一句话和后来发生的变化。内容默认只在本机；主动使用 AI 并确认后，才发送所选内容。这不是云备份。</HelpText>} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.space.sm }}>
      <View style={{ flex: 1, minWidth: 140 }}><Button label="记下一件事" onPress={onCreate} /></View>
      <TextAction label="回顾一段时间" onPress={onReview} />
    </View>
    {hasDraft ? <ActionRow title="继续上次的草稿" subtitle="本机草稿" onPress={onCreate} /> : null}
    <TextInput accessibilityLabel="搜索事件标题" onChangeText={setQuery} placeholder="搜索事件标题" value={query}
      placeholderTextColor={theme.color.textMuted} selectionColor={theme.color.primary}
      style={{ ...theme.typography.body, backgroundColor: theme.color.surface, borderColor: theme.color.border, borderRadius: theme.radius.md, borderWidth: theme.border.width, color: theme.color.text, padding: theme.space.md }} />
    <TopicFilters records={records} topic={topic} onSelect={setTopic} />
    {state === "loading" ? <LoadingStatus message="正在读取本机手记…" /> : null}
    {state === "error" ? <ErrorState title="手记读取失败" message="本机内容没有因此被删除。" actionLabel="重试" onAction={retry} /> : null}
    {state === "ready" && visible.length === 0 ? <EmptyState title="还没有符合条件的记录" message="可以从一件对你重要的事开始。" /> : null}
    {visible.map(record => <RecordRow key={record.id} record={record} onOpen={onOpen} />)}
    {reviews.length ? <PeriodReviews records={records} reviews={reviews} onOpen={onOpen} /> : null}
  </Screen>;
}

const TopicFilters = memo(function TopicFilters({ records, topic, onSelect }: {
  records: readonly JournalRecordSummary[]; topic: JournalTopic | null; onSelect(value: JournalTopic | null): void;
}) {
  const theme = useTheme();
  const customTopics = useMemo(() => [...new Set(records.flatMap(record => record.topics).filter(item => item.startsWith("custom:")))], [records]);
  return <ScrollView horizontal nestedScrollEnabled keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
    testID="journal-topic-filters" style={{ flexGrow: 0, minHeight: theme.size.secondaryActionHeight, width: "100%" }}
    contentContainerStyle={{ alignItems: "center", gap: theme.space.sm, paddingRight: theme.space.sm }}>
    {customTopics.map(key => <SecondaryButton inline key={key} selected={topic === key} label={journalTopicLabel(key)} onPress={() => onSelect(key)} />)}
    <SecondaryButton inline selected={topic === null} label="全部" onPress={() => onSelect(null)} />
    {JOURNAL_TOPICS.map(key => <SecondaryButton inline key={key} selected={topic === key} label={journalTopicLabel(key)} onPress={() => onSelect(key)} />)}
  </ScrollView>;
});

const RecordRow = memo(function RecordRow({ record, onOpen }: { record: JournalRecordSummary; onOpen(id: string): void }) {
  const theme = useTheme();
  const date = formatJournalDate(record.occurredAt);
  const topics = record.topics.map(journalTopicLabel).join(" · ");
  return <ActionRow testID={`journal-record-${record.id}`}
    title={record.title} subtitle={date} onPress={() => onOpen(record.id)}
    accessibilityLabel={`打开${record.title}，${date}，${record.highlight.text}，${topics}`}>
    <Text numberOfLines={2} style={{ ...theme.typography.body, color: theme.color.text }}>{record.highlight.text}</Text>
    {topics ? <Text style={{ ...theme.typography.caption, color: theme.color.textMuted }}>{topics}</Text> : null}
  </ActionRow>;
});

const PeriodReviews = memo(function PeriodReviews({ records, reviews, onOpen }: {
  records: readonly JournalRecordSummary[]; reviews: readonly JournalPeriodReview[]; onOpen(id: string): void;
}) {
  const theme = useTheme();
  const byId = new Map(records.map(record => [record.id, record]));
  return <View style={{ gap: theme.space.md }}>
    <Text accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.color.text }}>阶段回顾</Text>
    {reviews.map(review => <Card accessible={false} key={review.id} variant="muted">
      <Text style={{ ...theme.typography.heading, color: theme.color.text }}>{review.title}</Text>
      <Text style={{ ...theme.typography.caption, color: theme.color.textMuted }}>{review.periodStart.slice(0, 10)} — {review.periodEnd.slice(0, 10)}</Text>
      <Text style={{ ...theme.typography.body, color: theme.color.text }}>{review.body}</Text>
      {review.sourceRecordIds.map(id => {
        const source = byId.get(id);
        return source ? <ActionRow key={id} title={source.title} subtitle="回到原记录，写一个后来"
          accessibilityLabel={`回到原记录，写一个后来：${source.title}`} onPress={() => onOpen(id)} />
          : <Text key={id} style={{ color: theme.color.textMuted }}>原记录已删除</Text>;
      })}
    </Card>)}
  </View>;
});
