import { useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useTheme } from "../../../core/design/theme-provider";
import { useScreenBottomPadding } from "../../../core/ui/Screen";
import { Button } from "../../../core/ui/Button";
import { Card } from "../../../core/ui/Card";
import { InfoCard } from "../../../core/ui/info-card";
import { HelpText, PageHeader } from "../../../core/ui/page-header";
import { ActionRow } from "../../../core/ui/action-row";
import { TextAction } from "../../../core/ui/text-action";
import type { DeleteCapability } from "./SettingsScreen";

type DeleteState = "idle" | "confirming" | "deleting" | "error" | "success";

function DestructiveButton({
  label,
  loading = false,
  onPress,
}: {
  label: string;
  loading?: boolean;
  onPress(): void;
}) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: loading }}
      disabled={loading}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: pressed
          ? theme.color.surfacePressed
          : theme.color.dangerSurface,
        borderColor: theme.color.danger,
        borderCurve: "continuous",
        borderRadius: theme.radius.control,
        borderWidth: loading ? theme.border.selectedWidth : theme.border.width,
        flexDirection: "row",
        flexWrap: "wrap",
        gap: theme.space.sm,
        justifyContent: "center",
        minHeight: theme.size.primaryActionHeight,
        minWidth: theme.size.minimumTouchTarget,
        outlineColor: theme.color.focus,
        outlineOffset: theme.border.focusOffset,
        outlineWidth: focused ? theme.border.focusWidth : 0,
        paddingHorizontal: theme.space.lg,
        paddingVertical: theme.space.compact,
        width: "100%",
      })}
    >
      <Text
        style={{
          ...theme.typography.button,
          color: theme.color.onDanger,
          flexShrink: 1,
          textAlign: "center",
        }}
      >
        {label}
      </Text>
      {loading ? (
        <Text
          style={{ ...theme.typography.caption, color: theme.color.onDanger }}
        >
          处理中
        </Text>
      ) : null}
    </Pressable>
  );
}

export type AccountPrivacyScreenProps = {
  signedIn: boolean;
  onSignIn(): void;
  onDeleteAccount?: (() => void) | undefined;
  onBack(): void;
  deletion?: DeleteCapability | undefined;
};
export function AccountPrivacyScreen({
  signedIn,
  onSignIn,
  onDeleteAccount,
  onBack,
  deletion,
}: AccountPrivacyScreenProps) {
  const theme = useTheme();
  const paddingBottom = useScreenBottomPadding(theme.space.xl);
  const [deleteState, setDeleteState] = useState<DeleteState>("idle");
  const deletionInFlight = useRef(false);
  const deleteAll = async () => {
    if (!deletion || deletionInFlight.current) return;
    deletionInFlight.current = true;
    setDeleteState("deleting");
    try {
      await deletion.deleteAllData();
      setDeleteState("success");
    } catch {
      setDeleteState("error");
    } finally {
      deletionInFlight.current = false;
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      testID="account-privacy-scroll"
      contentContainerStyle={{
        alignSelf: "center",
        gap: theme.space.xl,
        maxWidth: theme.size.readableContentMax,
        paddingHorizontal: theme.space.lg,
        paddingVertical: theme.space.xl,
        paddingBottom,
        width: "100%",
      }}
      style={{ backgroundColor: theme.color.background, flex: 1 }}
    >
      <PageHeader
        title="账号与隐私"
        onBack={onBack}
        help={
          <>
            <HelpText>
              你可以在记忆卡片中管理 AI 的查看权限。完整对话只保存在这台设备上。
            </HelpText>
            <HelpText>
              本机清理与删除账号是不同操作，请分别查看确认说明。
            </HelpText>
          </>
        }
      />
      <InfoCard title="隐私与本机数据">
        <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>
          旅程草稿和完整对话只保存在这台设备上。能解锁设备的人可能看到这些内容。
        </Text>
        <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>
          登录后，记忆卡片会随账号同步。可以在每张卡片中管理 AI 的查看权限。
        </Text>
      </InfoCard>
      {!signedIn ? <ActionRow title="邮箱登录" onPress={onSignIn} /> : null}

      {deletion ? (
        <Card accessible={false}>
          <Text
            accessibilityRole="header"
            selectable
            style={{ ...theme.typography.heading, color: theme.color.text }}
          >
            删除本机数据
          </Text>
          <Text
            selectable
            style={{
              ...theme.typography.body,
              color: theme.color.textSecondary,
            }}
          >
            删除后会退出登录，清除本机的旅程进度、草稿、对话和设置。未同步的内容无法恢复，云端账号仍会保留。
          </Text>

          {deleteState === "idle" ? (
            <DestructiveButton
              label="删除全部本机数据"
              onPress={() => setDeleteState("confirming")}
            />
          ) : null}

          {deleteState === "confirming" ? (
            <View style={{ gap: theme.space.md }}>
              <Text
                accessibilityRole="alert"
                selectable
                style={{ ...theme.typography.body, color: theme.color.error }}
              >
                请再次确认：全部本机数据会被删除，并且无法恢复。
              </Text>
              <DestructiveButton
                label="确认删除全部本机数据"
                onPress={() => {
                  void deleteAll();
                }}
              />
              <TextAction
                label="取消删除"
                onPress={() => setDeleteState("idle")}
              />
            </View>
          ) : null}

          {deleteState === "deleting" ? (
            <View
              accessibilityLiveRegion="polite"
              style={{ gap: theme.space.sm }}
            >
              <DestructiveButton
                label="正在删除本机数据…"
                loading
                onPress={() => undefined}
              />
              <Text
                selectable
                style={{
                  ...theme.typography.caption,
                  color: theme.color.textSecondary,
                }}
              >
                完成前请留在这个画面。
              </Text>
            </View>
          ) : null}

          {deleteState === "error" ? (
            <View style={{ gap: theme.space.md }}>
              <Text
                accessibilityRole="alert"
                selectable
                style={{ ...theme.typography.body, color: theme.color.error }}
              >
                删除尚未完成；部分本机清理步骤可能已经完成。当前画面会保留，请安全重试直到显示完成。
              </Text>
              <DestructiveButton
                label="重试删除"
                onPress={() => {
                  void deleteAll();
                }}
              />
              <TextAction
                label="取消删除"
                onPress={() => setDeleteState("idle")}
              />
            </View>
          ) : null}

          {deleteState === "success" ? (
            <View
              accessibilityLiveRegion="polite"
              style={{ gap: theme.space.md }}
            >
              <Text
                accessibilityRole="alert"
                selectable
                style={{ ...theme.typography.body, color: theme.color.success }}
              >
                本机数据已删除。
              </Text>
              <Button label="返回首页" onPress={deletion.onContinue} />
            </View>
          ) : null}
        </Card>
      ) : null}

      {signedIn && onDeleteAccount ? (
        <Card accessible={false}>
          <Text accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.color.text }}>
            永久删除账号
          </Text>
          <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>
            删除账号前需要验证身份并再次确认。删除后无法恢复账号，该账号在这台设备上的 AI 对话历史也会被清除。
          </Text>
          <ActionRow
            title="删除账号"
            disabled={deleteState !== "idle"}
            onPress={onDeleteAccount}
          />
        </Card>
      ) : null}
    </ScrollView>
  );
}
