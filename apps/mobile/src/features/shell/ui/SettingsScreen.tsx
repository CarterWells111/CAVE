import { useRef, useState } from "react";
import { Alert, ScrollView, Text, TextInput, View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { useScreenBottomPadding } from "../../../core/ui/Screen";
import type { ResolvedTheme, ThemePreference } from "../../../core/design/theme";
import { Button } from "../../../core/ui/Button";
import { BottomSheet } from "../../../core/ui/bottom-sheet";
import { SecondaryButton } from "../../../core/ui/secondary-button";
import { HelpText, PageHeader } from "../../../core/ui/page-header";
import { SelectionField } from "../../../core/ui/selection-field";
import { ActionRow } from "../../../core/ui/action-row";
import { TextAction } from "../../../core/ui/text-action";
import { AccountProfileCard } from "../../account/ui/AccountProfileCard";
import { AccountPreferenceSettings } from "../../account/ui/AccountPreferenceSettings";

export type DeleteCapability = {
  deleteAllData(): Promise<void>;
  onContinue(): void;
};

type AccountCapability = {
  status: "signedOut" | "loading" | "ready" | "error";
  email?: string;
  profile?: { displayName: string; avatarUri?: string };
  error?: "load" | "save" | "permission" | "picker" | null;
  onSignIn?(): void;
  onRetry?(): void;
  chooseAvatar?(): Promise<void>;
  removeAvatar?(): Promise<void>;
  saveDisplayName?(value: string): Promise<void>;
};

export type SettingsScreenProps = {
  account?: AccountCapability | undefined;
  session?: { signedIn: boolean; logout(): Promise<void> } | null;
  appearancePreference: ThemePreference;
  appearanceSaving: boolean;
  onOpenAccountPrivacy(): void;
  resolvedTheme: ResolvedTheme;
  onAppearancePreferenceChange(preference: ThemePreference): Promise<void>;
  onBack(): void;
  onAdultRevoked?: (() => void) | undefined;
};

export function SettingsScreen({
  account,
  session,
  appearancePreference,
  appearanceSaving,
  onOpenAccountPrivacy,
  onAppearancePreferenceChange,
  onBack,
  onAdultRevoked,
  resolvedTheme,
}: SettingsScreenProps) {
  const theme = useTheme();
  const paddingBottom = useScreenBottomPadding(theme.space.xl);
  const [appearanceError, setAppearanceError] = useState(false);
  const [nicknameDraft, setNicknameDraft] = useState("");
  const [nicknameEditorOpen, setNicknameEditorOpen] = useState(false);
  const [nicknameError, setNicknameError] = useState<"invalid" | "save" | null>(null);
  const nicknameInFlight = useRef(false);
  const [nicknameSaving, setNicknameSaving] = useState(false);
  const [profileActionError, setProfileActionError] = useState(false);

  const changeAppearance = async (preference: ThemePreference) => {
    if (appearanceSaving || preference === appearancePreference) return;
    setAppearanceError(false);
    try {
      await onAppearancePreferenceChange(preference);
    } catch {
      setAppearanceError(true);
    }
  };

  const runProfileAction = async (action?: () => Promise<void>) => {
    if (action === undefined) return;
    setProfileActionError(false);
    try {
      await action();
    } catch {
      setProfileActionError(true);
    }
  };

  const openAvatarActions = () => {
    Alert.alert("更改头像", undefined, [
      { text: "从相册选择", onPress: () => { void runProfileAction(account?.chooseAvatar); } },
      { text: "恢复默认头像", onPress: () => { void runProfileAction(account?.removeAvatar); } },
      { text: "取消", style: "cancel" },
    ]);
  };

  const openNicknameEditor = () => {
    setNicknameDraft(account?.profile?.displayName ?? "");
    setNicknameError(null);
    setNicknameEditorOpen(true);
  };

  const saveNickname = async () => {
    if (nicknameInFlight.current || account?.saveDisplayName === undefined) return;
    const trimmed = nicknameDraft.trim();
    const length = Array.from(trimmed).length;
    if (length < 1 || length > 24) {
      setNicknameError("invalid");
      return;
    }
    setNicknameError(null);
    nicknameInFlight.current = true;
    setNicknameSaving(true);
    try {
      await account.saveDisplayName(trimmed);
      setNicknameEditorOpen(false);
    } catch {
      setNicknameError("save");
    } finally {
      nicknameInFlight.current = false;
      setNicknameSaving(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={{
        alignSelf: "center",
        gap: theme.space.lg,
        maxWidth: theme.size.readableContentMax,
        paddingHorizontal: theme.space.lg,
        paddingVertical: theme.space.xl,
        paddingBottom,
        width: "100%"
      }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.color.background, flex: 1 }}
      testID="settings-scroll"
    >
      <PageHeader title="设置" onBack={onBack} help={<>
        <HelpText>管理账户、保存方式、外观与这台设备上的内容。</HelpText>
        <HelpText>旅程可以直接阅读。使用 AI、记忆卡片和双人空间需要登录。</HelpText>
        <HelpText>旅程草稿和完整对话保存在这台设备上。记忆卡片会随账号同步，你可以逐条管理是否允许 AI 查看。</HelpText>
        <HelpText>聊天时，AI 可以使用当前对话和你允许查看的相关记忆。只有你在共同报告中点「聊一聊」后，AI 才会收到该报告。</HelpText>
      </>} />

      {account ? (
        <>
          <AccountProfileCard
            {...(account.profile?.avatarUri === undefined ? {} : { avatarUri: account.profile.avatarUri })}
            {...(account.profile?.displayName === undefined ? {} : { displayName: account.profile.displayName })}
            {...(account.email === undefined ? {} : { email: account.email })}
            {...(account.status === "signedOut" && account.onSignIn !== undefined
              ? { onSignIn: account.onSignIn }
              : {})}
            {...(account.onRetry === undefined ? {} : { onRetry: account.onRetry })}
            {...(account.status === "ready" && account.chooseAvatar !== undefined
              ? { onChangeAvatar: openAvatarActions }
              : {})}
            {...(account.status === "ready" && account.saveDisplayName !== undefined
              ? { onChangeDisplayName: openNicknameEditor }
              : {})}
            status={account.status}
          />
          {profileActionError || account.error === "save" || account.error === "picker" ? (
            <Text accessibilityRole="alert" selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>
              账号资料未保存，请重试。
            </Text>
          ) : null}
          {account.error === "permission" ? (
            <Text accessibilityRole="alert" selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>
              暂时无法访问相册，请检查系统权限后重试。
            </Text>
          ) : null}
        </>
      ) : null}

      <BottomSheet
        title="更改昵称"
        visible={nicknameEditorOpen && account?.status === "ready"}
        dismissible={!nicknameSaving}
        onClose={() => setNicknameEditorOpen(false)}
      >
        <TextInput
          accessibilityLabel="昵称"
          autoCapitalize="none"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => { void saveNickname(); }}
          editable={!nicknameSaving}
          maxLength={48}
          onChangeText={(value) => {
            setNicknameDraft(value);
            setNicknameError(null);
          }}
          style={{
            ...theme.typography.body,
            backgroundColor: theme.color.surfaceMuted,
            borderColor: nicknameError === "invalid" ? theme.color.error : theme.color.interactiveBorder,
            borderRadius: theme.radius.control,
            borderWidth: theme.border.width,
            color: theme.color.text,
            minHeight: theme.size.minimumTouchTarget,
            paddingHorizontal: theme.space.md,
            paddingVertical: theme.space.compact,
          }}
          value={nicknameDraft}
          selectionColor={theme.color.primary}
        />
        {nicknameError === null ? (
          <Text style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>
            {Array.from(nicknameDraft.trim()).length} / 24
          </Text>
        ) : null}
        {nicknameError === "invalid" ? (
          <Text accessibilityRole="alert" selectable style={{ ...theme.typography.caption, color: theme.color.error }}>
            昵称需要 1–24 个字符。
          </Text>
        ) : null}
        {nicknameError === "save" ? (
          <Text accessibilityRole="alert" selectable style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>
            账号资料未保存，请重试。
          </Text>
        ) : null}
        <Button label="保存昵称" loading={nicknameSaving} onPress={() => { void saveNickname(); }} />
        <TextAction
          disabled={nicknameSaving}
          label="取消"
          onPress={() => setNicknameEditorOpen(false)}
        />
      </BottomSheet>

      <View style={{ gap: theme.space.sm }}>
        <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.textSecondary }}>
          使用偏好
        </Text>
        <AccountPreferenceSettings onRevoke={onAdultRevoked ?? (() => undefined)} />
        <SelectionField<ThemePreference> label="外观" value={appearancePreference} disabled={appearanceSaving}
          options={[
            { value: "system", label: "跟随系统", detail: `当前：${resolvedTheme === "dark" ? "深色" : "亮色"}` },
            { value: "light", label: "亮色" },
            { value: "dark", label: "深色" },
          ]} onChange={(value) => { void changeAppearance(value); }} />
        {appearanceSaving ? (
          <Text accessibilityLiveRegion="polite" selectable style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>
            正在保存外观设置…
          </Text>
        ) : null}
        {appearanceError ? (
          <Text accessibilityRole="alert" selectable style={{ ...theme.typography.body, color: theme.color.error }}>
            外观设置未保存，请重试。
          </Text>
        ) : null}
      </View>

      <View style={{ gap: theme.space.sm }}>
        <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.textSecondary }}>
          账号管理
        </Text>
        <ActionRow title="账号与隐私" subtitle="数据保存与账号安全" onPress={onOpenAccountPrivacy} />
      </View>
      {session ? <LogoutAction signedIn={session.signedIn} logout={session.logout} /> : null}
    </ScrollView>
  );
}

function LogoutAction({ signedIn, logout }: { signedIn: boolean; logout(): Promise<void> }) {
  const theme = useTheme();
  const trigger = useRef<View>(null);
  const inFlight = useRef(false);
  const [state, setState] = useState<"closed" | "confirming" | "saving" | "error">("closed");
  const saving = state === "saving";

  const confirm = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setState("saving");
    try {
      await logout();
      setState("closed");
    } catch {
      setState("error");
    } finally {
      inFlight.current = false;
    }
  };

  // Local session cleanup can still fail after auth has switched to signedOut.
  return (
    <>
      {signedIn ? (
        <SecondaryButton ref={trigger} label="退出登录" onPress={() => setState("confirming")} />
      ) : null}
      <BottomSheet
        title="确认退出登录"
        visible={state !== "closed" && (signedIn || state !== "confirming")}
        dismissible={!saving}
        returnFocusRef={trigger}
        onClose={() => setState("closed")}
      >
        <Text style={{ ...theme.typography.body, color: theme.color.textSecondary }}>
          退出后，本机资料会保留。重新登录后才能使用 AI、记忆卡片和双人空间。
        </Text>
        {state === "error" ? (
          <Text accessibilityRole="alert" style={{ ...theme.typography.body, color: theme.color.error }}>
            退出尚未完成，请重试。
          </Text>
        ) : null}
        <Button label="确认退出登录" loading={saving} onPress={() => { void confirm(); }} />
        <TextAction label="取消退出" disabled={saving} onPress={() => setState("closed")} />
      </BottomSheet>
    </>
  );
}
