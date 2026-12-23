import { Ionicons } from "@expo/vector-icons";
import { memo, type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../core/design/theme-provider";
import type { ChatLine, OverlayProps } from "../cave-bridge";
import { CaveLogo } from "./CaveLauncher";
import { CaveQuota } from "./CaveQuota";

// Local prompts are display-only and never used as fallback follow-ups.
const openingPrompts = [
  "我想梳理一下最近的情绪",
  "我想更了解自己的身体",
  "我该怎么跟伴侣说出自己的边界？",
];

function AssistantMark() {
  const { color, typography } = useTheme();
  return (
    <View style={styles.mark}>
      <CaveLogo size={23} />
      <Text style={[typography.label, { color: color.textSecondary }]}>内界 AI</Text>
    </View>
  );
}

const Message = memo(function Message({ line, onOpenMemory }: {
  line: ChatLine;
  onOpenMemory: OverlayProps["onOpenMemory"];
}) {
  const { color, typography } = useTheme();
  if (line.role === "user") {
    return (
      <View style={[styles.bubble, { backgroundColor: color.surfaceAccent }]}>
        <Text selectable style={[typography.body, { color: color.text }]}>{line.text}</Text>
      </View>
    );
  }
  return (
    <View>
      <AssistantMark />
      <Text selectable style={[typography.body, { color: color.text }]}>{line.text}</Text>
      {line.links?.map(link => (
        <Pressable
          key={link.kind + link.id}
          accessibilityRole="link"
          onPress={() => onOpenMemory(link.id)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <Text style={[typography.label, { color: color.textTertiary }]}>
            {link.kind === "created" ? "新建记忆" : "参考记忆"} · {link.title}  ›
          </Text>
        </Pressable>
      ))}
    </View>
  );
});

type FeedProps = Pick<OverlayProps, "messages" | "openingReady" | "busy" | "error" | "onOpenMemory" | "suggestions"> & {
  retryLabel: string | null;
  exhausted: boolean;
  following: RefObject<boolean>;
  onSuggest: (text: string) => void;
  onRetry: () => void;
};

// Keep draft edits out of the virtualized list, and leave readers of older messages in place.
const Feed = memo(function Feed({
  messages, openingReady = false, busy, error, onOpenMemory, suggestions, exhausted, retryLabel, onSuggest, onRetry, following,
}: FeedProps) {
  const { color, typography } = useTheme();
  const list = useRef<FlatList<ChatLine>>(null);
  const layout = useRef({ viewport: 0, content: 0, prompts: 0 });
  const opening = openingReady && messages.length === 0 && !busy && !error;
  const showSuggestions = messages.length > 0 && !busy && !error && !exhausted && suggestions.length > 0;
  // Keep the end of the reply in view even if three wrapped prompts fill the sheet.
  // The rest of the prompts remain reachable in the same scrollable list.
  const anchor = (content: number, viewport: number) => {
    if (opening) return 0;
    const overflow = showSuggestions ? Math.max(0, layout.current.prompts - viewport / 3) : 0;
    return Math.max(0, content - viewport - overflow);
  };
  const follow = () => {
    const { content, viewport } = layout.current;
    if (!following.current || !viewport || !content || (showSuggestions && !layout.current.prompts)) return;
    list.current?.scrollToOffset({ offset: anchor(content, viewport), animated: false });
  };
  return (
    <FlatList
      ref={list}
      style={styles.fill}
      contentContainerStyle={styles.log}
      accessibilityLabel="当前对话"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      data={messages}
      keyExtractor={line => line.id}
      renderItem={({ item }) => <Message line={item} onOpenMemory={onOpenMemory} />}
      onLayout={event => {
        layout.current.viewport = event.nativeEvent.layout.height;
        follow();
      }}
      onContentSizeChange={(_, height) => {
        layout.current.content = height;
        follow();
      }}
      onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
        following.current = anchor(contentSize.height, layoutMeasurement.height) - contentOffset.y < 48;
      }}
      ListFooterComponent={
        busy ? (
          <Text accessibilityLiveRegion="polite" style={[typography.caption, { color: color.textSecondary }]}>正在输入…</Text>
        ) : error ? (
          <View>
            <Text accessibilityRole="alert" style={[typography.caption, { color: color.error }]}>{error}</Text>
            {retryLabel && (
              <Pressable accessibilityRole="button" onPress={onRetry} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
                <Text style={[typography.button, { color: color.primary }]}>{retryLabel}</Text>
              </Pressable>
            )}
          </View>
        ) : opening || showSuggestions ? (
          <View
            testID={opening ? "cave-opening" : "cave-suggestions"}
            style={styles.suggestions}
            onLayout={opening ? undefined : event => {
              layout.current.prompts = event.nativeEvent.layout.height;
              follow();
            }}
          >
            {opening && <AssistantMark />}
            {(opening ? openingPrompts : suggestions).map(text => (
              <Pressable
                key={text}
                accessibilityRole="button"
                accessibilityLabel={text}
                accessibilityHint="填入后可编辑，替换已有草稿前会请你确认"
                onPress={() => onSuggest(text)}
                style={({ pressed }) => [
                  styles.action, styles.suggestion, { borderColor: color.borderSoft, backgroundColor: color.background },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[typography.caption, { color: color.text }]}>{text}</Text>
              </Pressable>
            ))}
          </View>
        ) : null
      }
    />
  );
});

export function CaveChat({
  retryable = true, localSaveRetry = false, conversationRevision = 0, onComposerFocusChange,
  messages, openingReady = false, busy, error, onOpenMemory, suggestions, remaining, onRetry, draft, onDraftChange, onSend, onPanelChange, panel,
}: OverlayProps & { conversationRevision?: number; onComposerFocusChange?: (focused: boolean) => void }) {
  const { color, typography } = useTheme();
  const { fontScale } = useWindowDimensions();
  const input = useRef<TextInput>(null);
  const following = useRef(true);
  const [focused, setFocused] = useState(false);
  const [compact, setCompact] = useState(false);
  const exhausted = remaining !== null && remaining <= 0;
  const disabled = busy || exhausted || !draft.trim();
  const retryLabel = error && retryable && (localSaveRetry || !exhausted)
    ? (localSaveRetry ? "重试本机保存" : "重试")
    : null;
  // Keep the feed callback stable while typing. A native alert may outlive
  // the draft, recommendation, or account-scoped onDraftChange that opened it.
  const currentDraft = useRef(draft);
  const confirmation = useRef(0);
  useLayoutEffect(() => {
    currentDraft.current = draft;
    return () => {
      confirmation.current++;
      currentDraft.current = "";
    };
  }, [draft, onDraftChange, suggestions, messages, busy, error, exhausted, conversationRevision, panel]);
  const suggest = useCallback((text: string) => {
    const ticket = ++confirmation.current;
    if (currentDraft.current === text) {
      input.current?.focus();
      return;
    }
    const cancel = () => {
      if (confirmation.current === ticket) confirmation.current++;
    };
    const replace = () => {
      if (confirmation.current !== ticket) return;
      confirmation.current++;
      onDraftChange(text, "suggestion");
      input.current?.focus();
    };
    if (!currentDraft.current.trim()) return replace();
    Alert.alert("替换草稿？", "推荐内容将替换尚未发送的草稿。替换后仍可编辑。", [
      { text: "取消", style: "cancel", onPress: cancel },
      { text: "替换草稿", style: "destructive", onPress: replace },
    ], { cancelable: true, onDismiss: cancel });
  }, [onDraftChange]);
  // Send and retry share the same window while the host updates its busy state.
  const lastSubmission = useRef(-Infinity);
  useLayoutEffect(() => {
    following.current = true;
    lastSubmission.current = -Infinity;
  }, [conversationRevision]);
  const beginSubmission = useCallback(() => {
    const now = performance.now();
    if (busy || now - lastSubmission.current < 300) return false;
    lastSubmission.current = now;
    following.current = true;
    return true;
  }, [busy]);
  const retry = useCallback(() => {
    if (retryLabel && beginSubmission()) onRetry();
  }, [retryLabel, beginSubmission, onRetry]);
  function send() {
    if (!disabled && beginSubmission()) onSend(draft.trim());
  }
  return (
    <View
      style={styles.fill}
      onLayout={({ nativeEvent: { layout } }) => setCompact(layout.height < 200 && layout.width >= 360)}
    >
      <Feed
        key={conversationRevision}
        retryLabel={retryLabel}
        messages={messages} openingReady={openingReady} busy={busy} error={error} suggestions={suggestions}
        exhausted={exhausted} onOpenMemory={onOpenMemory} onSuggest={suggest} onRetry={retry} following={following}
      />
      <View style={[styles.footer, compact && styles.compact, { borderColor: color.borderSoft }]}>
        <View style={[styles.composer, compact && styles.fill, { borderColor: focused ? color.focus : color.borderSoft, backgroundColor: color.background }]}>
          <TextInput
            ref={input}
            multiline
            submitBehavior="newline"
            accessibilityLabel="发给内界 AI 的消息"
            value={draft}
            onChangeText={text => {
              confirmation.current++;
              currentDraft.current = text;
              onDraftChange(text);
            }}
            placeholder={exhausted ? "今日额度已用完" : "和内界聊聊…"}
            placeholderTextColor={color.textSecondary}
            onFocus={() => {
              setFocused(true);
              onComposerFocusChange?.(true);
              if (panel === "half") onPanelChange("full");
            }}
            onBlur={() => {
              setFocused(false);
              onComposerFocusChange?.(false);
            }}
            style={[typography.body, styles.input, { color: color.text, maxHeight: Math.max(compact ? 44 : 88, typography.body.lineHeight * fontScale + 16) }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="发送"
            accessibilityState={{ disabled, busy }}
            disabled={disabled}
            onPress={send}
            style={({ pressed }) => [styles.send, { backgroundColor: disabled ? color.disabledFill : pressed ? color.primaryPressed : color.primary }]}
          >
            <Ionicons name="arrow-up" size={22} color={disabled ? color.textSecondary : color.onPrimary} />
          </Pressable>
        </View>
        <View style={[styles.bottom, compact && styles.narrow]}>
          <CaveQuota remaining={remaining} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="收起"
            onPress={() => onPanelChange("closed")}
            style={({ pressed }) => [styles.fold, pressed && styles.pressed]}
          >
            {!compact && <Text style={[typography.caption, { color: color.textSecondary }]}>收起</Text>}
            <Ionicons name="chevron-down" size={16} color={color.textSecondary} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  log: { paddingHorizontal: 17, paddingVertical: 10, gap: 12 },
  bubble: { alignSelf: "flex-end", maxWidth: "87%", borderRadius: 17, borderBottomRightRadius: 4, paddingHorizontal: 14, paddingVertical: 9 },
  mark: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 2 },
  action: { alignSelf: "flex-start", maxWidth: "100%", minHeight: 44, justifyContent: "center" },
  pressed: { opacity: 0.7 },
  suggestions: { gap: 8 },
  suggestion: { alignSelf: "stretch", paddingHorizontal: 13, borderWidth: 1, borderRadius: 21, paddingVertical: 8 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, paddingHorizontal: 12 },
  compact: { flexDirection: "row-reverse", alignItems: "center", paddingVertical: 3 },
  narrow: { maxWidth: "42%" },
  composer: { flexDirection: "row", alignItems: "flex-end", borderWidth: 1, borderRadius: 25, padding: 3, paddingLeft: 14, gap: 5 },
  input: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 8, paddingHorizontal: 0 },
  send: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  bottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 5 },
  fold: { minHeight: 44, minWidth: 44, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4, paddingHorizontal: 8 },
});
