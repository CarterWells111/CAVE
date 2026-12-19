import { Pressable, Text, View } from "react-native";
import { useState } from "react";

import { useTheme } from "../../../core/design/theme-provider";
import { ErrorState } from "../../../core/ui/ErrorState";
import { HelpText, PageHeader } from "../../../core/ui/page-header";
import { JourneyMap } from "../../explore/ui/journey-map";
import { ShellLoading, type ShellLoadState } from "./shell-ui-components";

export type HomeScreenProps = {
  account?: {
    status: "signedOut" | "loading" | "ready" | "error";
    displayName?: string;
    onOpen(): void;
  };
  loadState?: ShellLoadState;
  onRetry?: () => void;
  onOpenSample: (id: string) => void;
  onOpenScenario: () => void | Promise<void>;
  scenarioPending?: boolean;
  scenarioError?: boolean;
};

export function HomeScreen({
  account, loadState = "ready", onRetry, onOpenSample, onOpenScenario,
  scenarioPending = false, scenarioError = false,
}: HomeScreenProps) {
  const theme = useTheme();
  const [accountFocused, setAccountFocused] = useState(false);
  const accountLabel = account?.status === "signedOut" ? "登录"
    : account?.status === "loading" ? "正在检查账号状态…"
      : account?.status === "ready" ? `查看${account.displayName ?? "内界用户"}的账号` : "打开账号";
  return (
    <View style={{ gap: theme.space.lg, minWidth: 0 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: theme.space.md }}>
        <Text selectable style={{ ...theme.typography.heading, color: theme.color.primary, letterSpacing: 2 }}>CAVE 内界</Text>
        {account ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={accountLabel}
            accessibilityState={{ busy: account.status === "loading", disabled: account.status === "loading" }}
            disabled={account.status === "loading"}
            onFocus={() => setAccountFocused(true)}
            onBlur={() => setAccountFocused(false)}
            onPress={account.onOpen}
            style={({ pressed }) => ({
              minHeight: theme.size.minimumTouchTarget, minWidth: theme.size.minimumTouchTarget,
              justifyContent: "center", borderRadius: theme.radius.pill,
              paddingHorizontal: theme.space.md, paddingVertical: theme.space.sm,
              backgroundColor: pressed ? theme.color.surfacePressed : theme.color.surface,
              borderWidth: theme.border.width, borderColor: theme.color.borderSoft, flexShrink: 1,
              outlineColor: theme.color.focus, outlineOffset: theme.border.focusOffset,
              outlineWidth: accountFocused ? theme.border.focusWidth : 0,
            })}
          >
            <Text style={{ ...theme.typography.caption, color: account.status === "loading" ? theme.color.textSecondary : theme.color.primary, flexShrink: 1 }}>
              {account.status === "signedOut" ? "登录" : account.status === "loading" ? "账号加载中" : account.displayName ?? "我的"}
            </Text>
          </Pressable>
        ) : null}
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
