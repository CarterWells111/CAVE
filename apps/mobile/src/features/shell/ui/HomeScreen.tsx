import { Ionicons } from "@expo/vector-icons";
import { Image, Pressable, Text, View } from "react-native";
import { useState, type ReactNode } from "react";

import { useTheme } from "../../../core/design/theme-provider";
import { ErrorState } from "../../../core/ui/ErrorState";
import { HelpText, PageHeader } from "../../../core/ui/page-header";
import { JourneyMap } from "../../explore/ui/journey-map";
import { ShellLoading, type ShellLoadState } from "./shell-ui-components";

export function HomeAvatar({ avatarUri, onOpen }: { avatarUri?: string | undefined; onOpen(): void }) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const size = theme.size.minimumTouchTarget;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="我的"
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={onOpen}
      style={({ pressed }) => ({
        height: size, width: size, alignItems: "center", justifyContent: "center",
        borderRadius: theme.radius.pill, opacity: pressed ? 0.75 : 1,
        backgroundColor: theme.color.surfaceAccent,
        outlineColor: theme.color.focus, outlineOffset: theme.border.focusOffset,
        outlineWidth: focused ? theme.border.focusWidth : 0,
      })}
    >
      {avatarUri ? (
        <Image
          accessible={false}
          testID="home-account-avatar"
          source={{ uri: avatarUri }}
          style={{ height: size, width: size, borderRadius: theme.radius.pill }}
        />
      ) : <Ionicons accessible={false} name="person" size={theme.size.icon} color={theme.color.primary} />}
    </Pressable>
  );
}

export type HomeScreenProps = {
  profileAction?: ReactNode;
  loadState?: ShellLoadState;
  onRetry?: () => void;
  onOpenSample: (id: string) => void;
  onOpenScenario: () => void | Promise<void>;
  scenarioPending?: boolean;
  scenarioError?: boolean;
};

export function HomeScreen({
  profileAction, loadState = "ready", onRetry, onOpenSample, onOpenScenario,
  scenarioPending = false, scenarioError = false,
}: HomeScreenProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.lg, minWidth: 0 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.md }}>
        <Text selectable style={{ ...theme.typography.heading, color: theme.color.primary, letterSpacing: 2, flexShrink: 1 }}>CAVE 内界</Text>
        {profileAction}
      </View>
      <View style={{ gap: theme.space.xs }}>
        <Text selectable style={{ ...theme.typography.caption, color: theme.color.textSecondary, letterSpacing: 2 }}>跟随自己的节奏</Text>
        <PageHeader title="选择一段旅程" help={<>
          <HelpText>没有固定顺序，从此刻想探索的地方开始。</HelpText>
          <HelpText>旅程 01—06 均可阅读参考内容；医学与性健康内容仍待专业复核。旅程 04 的个人偏好卡仅保存在本机，不会自动分享。第一次过夜是可选的独立情景体验。</HelpText>
        </>} />
      </View>
      {loadState === "loading" ? <ShellLoading /> : null}
      {loadState === "error" ? (
        <ErrorState
          title="读取失败" message="暂时无法读取本机首页内容。你的记录没有因此被删除。"
          actionLabel="重试" {...(onRetry ? { onAction: onRetry } : {})}
        />
      ) : null}
      {loadState === "ready" ? (
        <JourneyMap onOpenSample={onOpenSample} onOpenScenario={onOpenScenario} scenarioPending={scenarioPending} scenarioError={scenarioError} />
      ) : null}
    </View>
  );
}
