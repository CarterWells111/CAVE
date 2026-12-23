import { Ionicons } from "@expo/vector-icons";
import { memo, type RefObject, useCallback, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../core/design/theme-provider";
import type { ChatLine, OverlayProps } from "../cave-bridge";
import { CaveLogo } from "./CaveLauncher";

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
      <View style={styles.mark}>
        <CaveLogo size={23} />
        <Text style={[typography.label, { color: color.textSecondary }]}>内界 AI</Text>
      </View>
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

type FeedProps = Pick<OverlayProps, "messages" | "busy" | "error" | "onOpenMemory" | "suggestions"> & {
  retryable: boolean;
  exhausted: boolean;
  following: RefObject<boolean>;
  onSuggest: (text: string) => void;
  onRetry: () => void;
};

// Keep draft edits out of the virtualized list, and leave readers of older messages in place.
const Feed = memo(function Feed({
  messages, busy, error, onOpenMemory, suggestions, exhausted, retryable, onSuggest, onRetry, following,
}: FeedProps) {
  const { color, typography } = useTheme();
  const list = useRef<FlatList<ChatLine>>(null);
  const follow = () => {
    if (following.current) list.current?.scrollToEnd({ animated: false });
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
      onLayout={follow}
      onContentSizeChange={follow}
      onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
        following.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 48;
      }}
      ListFooterComponent={
        busy ? (
          <Text accessibilityLiveRegion="polite" style={[typography.caption, { color: color.textSecondary }]}>正在输入…</Text>
        ) : error ? (
          <View>
            <Text accessibilityRole="alert" style={[typography.caption, { color: color.error }]}>{error}</Text>
            {!exhausted && retryable && (
              <Pressable accessibilityRole="button" onPress={onRetry} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
                <Text style={[typography.button, { color: color.primary }]}>重试</Text>
              </Pressable>
            )}
          </View>
        ) : !exhausted && suggestions.length ? (
          <View style={styles.suggestions}>
            {suggestions.map(text => (
              <Pressable
                key={text}
                accessibilityRole="button"
                accessibilityHint="填入输入框，可继续编辑"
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
  retryable = true,
  messages, busy, error, onOpenMemory, suggestions, remaining, onRetry, draft, onDraftChange, onSend, onPanelChange, panel,
}: OverlayProps) {
  const { color, typography } = useTheme();
  const { fontScale } = useWindowDimensions();
  const input = useRef<TextInput>(null);
  const following = useRef(true);
  const [focused, setFocused] = useState(false);
  const [compact, setCompact] = useState(false);
  const exhausted = remaining !== null && remaining <= 0;
  const disabled = busy || exhausted || !draft.trim();
  const suggest = useCallback((text: string) => {
    onDraftChange(text);
    input.current?.focus();
  }, [onDraftChange]);
  // Send and retry share the same window while the host updates its busy state.
  const lastSubmission = useRef(-Infinity);
  const beginSubmission = useCallback(() => {
    const now = performance.now();
    if (busy || exhausted || now - lastSubmission.current < 300) return false;
    lastSubmission.current = now;
    following.current = true;
    return true;
  }, [busy, exhausted]);
  const retry = useCallback(() => {
    if (error && retryable && beginSubmission()) onRetry();
  }, [error, retryable, beginSubmission, onRetry]);
  function send() {
    if (!disabled && beginSubmission()) onSend(draft.trim());
  }
  return (
    <View
      style={styles.fill}
      onLayout={({ nativeEvent: { layout } }) => setCompact(layout.height < 200 && layout.width >= 360)}
    >
      <Feed
        retryable={retryable}
        messages={messages} busy={busy} error={error} suggestions={suggestions}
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
            onChangeText={onDraftChange}
            placeholder={exhausted ? "今日额度已用完" : "和内界聊聊…"}
            placeholderTextColor={color.textSecondary}
            onFocus={() => {
              setFocused(true);
              if (panel === "half") onPanelChange("full");
            }}
            onBlur={() => setFocused(false)}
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
          <Text style={[typography.label, styles.quota, { color: color.textSecondary }]}>
            {remaining === null ? "今日额度待确认" : `今日剩余 ${Math.max(0, remaining)} 次`}
          </Text>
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
  suggestions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  suggestion: { paddingHorizontal: 13, borderWidth: 1, borderRadius: 21, paddingVertical: 4 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, paddingHorizontal: 12 },
  compact: { flexDirection: "row", alignItems: "center", paddingVertical: 3 },
  narrow: { maxWidth: "42%" },
  composer: { flexDirection: "row", alignItems: "flex-end", borderWidth: 1, borderRadius: 25, padding: 3, paddingLeft: 14, gap: 5 },
  input: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 8, paddingHorizontal: 0 },
  send: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  bottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 5 },
  quota: { flexShrink: 1 },
  fold: { minHeight: 44, minWidth: 44, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4, paddingHorizontal: 8 },
});
