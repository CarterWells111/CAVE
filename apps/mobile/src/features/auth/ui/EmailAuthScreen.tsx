import { EmailChallengeRequestSchema, PasswordSchema, type EmailChallengeAccepted } from "@cave/contracts";
import { useEffect, useRef, useState } from "react";
import { AppState, Keyboard, Platform, Text, type TextInput, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { Button } from "../../../core/ui/Button";
import { Card } from "../../../core/ui/Card";
import { IconTextAction } from "../../../core/ui/icon-text-action";
import { HelpText, PageHelp } from "../../../core/ui/page-header";
import { Screen } from "../../../core/ui/Screen";
import { TextAction } from "../../../core/ui/text-action";
import { CaveLogo } from "../../cave-ai-ui/CaveLauncher";
import { AuthField } from "./AuthField";
import { getAuthErrorMessage } from "./auth-error-message";

type Props = {
  status: "loading" | "signedOut" | "signedIn" | "offline";
  onBack(): void;
  onSettings(): void;
  onRequestEmail(email: string): Promise<EmailChallengeAccepted>;
  onVerifyCode(challengeId: string, code: string, email: string): Promise<void>;
  onPasswordLogin?(email: string, password: string): Promise<void>;
  onRegister?(challengeId: string, code: string, email: string, password: string): Promise<void>;
};

type AcceptedChallenge = {
  accepted: EmailChallengeAccepted;
  email: string;
  resendAt: number;
};

type Mode = "code" | "password" | "register";

const compactHeight = 480;

export function EmailAuthScreen(props: Props) {
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const [shortViewport, setShortViewport] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(() => Keyboard.isVisible());
  const compact = keyboardOpen || shortViewport || height < compactHeight;

  // iOS overlays the window. Wait for a completed dismissal before restoring the logo.
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const [email, setEmail] = useState("");
  const [checkedEmail, setCheckedEmail] = useState(false);
  const [mode, setMode] = useState<Mode>("code");
  const [password, setPassword] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<AcceptedChallenge | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const passwordInput = useRef<TextInput>(null);

  useEffect(() => {
    if (challenge === null) return;
    const update = () => setRemaining(Math.max(0, Math.ceil((challenge.resendAt - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") update(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [challenge]);

  const run = async (action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try { await action(); } catch (caught) {
      if (__DEV__) console.warn("auth.action.failed");
      setError(getAuthErrorMessage(caught, true));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  const reset = (next: Mode) => {
    setMode(next);
    setCheckedEmail(false);
    setChallenge(null);
    setPassword("");
    setCode("");
    setError(null);
  };
  const send = async (address: string) => {
    const accepted = await props.onRequestEmail(address);
    setCode("");
    setChallenge({ accepted, email: address, resendAt: Date.now() + accepted.resendAfterSeconds * 1000 });
  };
  const registration = mode === "register";
  const address = email.trim().toLowerCase();
  const validEmail = EmailChallengeRequestSchema.shape.email.safeParse(address).success;
  const validPassword = mode === "code" || PasswordSchema.safeParse(password).success;
  const canSubmit = challenge ? /^\d{6}$/u.test(code) : validEmail && validPassword;
  const submit = () => {
    setCheckedEmail(true);
    if (!canSubmit) return;
    void run(async () => {
      if (challenge) {
        if (registration) {
          if (!props.onRegister) throw new Error("registration-unavailable");
          await props.onRegister(challenge.accepted.challengeId, code, challenge.email, password);
        } else {
          await props.onVerifyCode(challenge.accepted.challengeId, code, challenge.email);
        }
      } else if (mode === "password") {
        if (!props.onPasswordLogin) throw new Error("password-login-unavailable");
        await props.onPasswordLogin(address, password);
      } else {
        return send(address);
      }
      setPassword("");
      setCode("");
    });
  };
  const caption = { ...theme.typography.caption, color: theme.color.textSecondary };
  const signedOut = props.status === "signedOut";
  const label = challenge ? registration ? "注册并登录" : "登录" : mode === "password" ? "登录" : "获取验证码";
  const heading = challenge ? "输入验证码" : registration ? "注册" : "登录内界";
  const back = () => {
    if (signedOut && challenge) reset(mode);
    else if (signedOut && registration) reset("code");
    else props.onBack();
  };
  return <Screen contentSafeAreaTop keyboardDismissMode="interactive" scrollResetKey={challenge ? "verify" : mode}
    onLayout={({ nativeEvent }) => setShortViewport(nativeEvent.layout.height < compactHeight)}
    contentContainerStyle={{ paddingTop: compact ? theme.space.xs : theme.space.md, gap: compact ? theme.space.sm : theme.space.lg + theme.space.xs }}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm }}>
      <IconTextAction icon="chevron-back" iconOnly label="返回" onPress={back} disabled={pending} />
      <View style={{ flexDirection: "row", flexShrink: 1, alignItems: "center", gap: theme.space.sm }}>
        <PageHelp title="邮箱账户">
          <HelpText>邮箱仅用于登录和账户安全。成年确认与界面称呼会保存到账号。记忆卡片会随账号同步，对话历史只保存在本机。</HelpText>
          <HelpText>验证码在邮件注明的时间内有效。为保护隐私，无论邮箱是否已注册，发送提示都相同。</HelpText>
        </PageHelp>
        {signedOut && !registration && !challenge
          ? <TextAction label="注册" disabled={pending} onPress={() => reset("register")} />
          : null}
      </View>
    </View>
    {props.status === "loading" ? <Text accessibilityLiveRegion="polite" style={caption}>正在确认登录状态…</Text>
      : !signedOut ? <Card accessible={false}>
        <Text accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.color.text }}>
          {props.status === "offline" ? "已登录（当前离线）" : "已登录"}
        </Text>
        <Text style={caption}>可在设置中管理个人资料和账号安全。</Text>
        <Button label="前往设置" onPress={props.onSettings} />
      </Card> : <View style={{ gap: compact ? theme.space.sm : theme.space.card, paddingHorizontal: width < 331 ? 0 : width < 375 ? theme.space.sm : theme.space.xs }}>
        {!compact ? <View testID="login-logo" style={{ alignSelf: "flex-start", borderRadius: theme.radius.pill, shadowColor: theme.color.brandDeep,
          shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 3 } }}>
          <CaveLogo size={67} />
        </View> : null}
        <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.color.text, fontSize: compact ? 20 : 25,
          lineHeight: compact ? 28 : 35, fontFamily: Platform.select({ ios: "Songti SC", android: "serif" }) }}>
          {heading}
        </Text>
        {challenge ? <View key="verify" style={{ gap: compact ? theme.space.xs : theme.space.compact }}>
          <Text selectable style={compact ? caption : { ...theme.typography.body, color: theme.color.textSecondary }}>验证码已发送至 {challenge.email}</Text>
          <AuthField label="6 位验证码" leadingIcon="mail-outline" autoFocus autoComplete="one-time-code" inputMode="numeric"
            returnKeyType="done" onSubmitEditing={submit} editable={!pending}
            onChangeText={value => { setCode(value.replace(/\D/gu, "").slice(0, 6)); setError(null); }}
            style={{ fontVariant: ["tabular-nums"], letterSpacing: 3 }} value={code} />
          <Text style={caption}>
            {challenge.accepted.expiresInSeconds % 60 === 0
              ? challenge.accepted.expiresInSeconds / 60 + " 分钟"
              : challenge.accepted.expiresInSeconds + " 秒"}内有效
          </Text>
        </View> : <View key="credentials" style={{ gap: theme.space.compact }}>
          <AuthField label="邮箱地址" leadingIcon="mail-outline" autoComplete="email" inputMode="email" editable={!pending}
            returnKeyType={mode === "code" ? "done" : "next"}
            onBlur={() => { if (address) setCheckedEmail(true); }}
            onSubmitEditing={() => mode === "code" ? submit() : passwordInput.current?.focus()}
            onChangeText={value => { setEmail(value); setError(null); }}
            value={email}
            {...(checkedEmail && !validEmail ? { warning: address ? "请检查邮箱格式，例如 name@example.com。" : "请输入邮箱地址。" } : {})} />
          {mode !== "code" ? <AuthField key={mode} ref={passwordInput} label={registration ? "设置密码" : "密码"}
            leadingIcon="lock-closed-outline" password autoComplete={registration ? "new-password" : "current-password"}
            editable={!pending} returnKeyType="done" onSubmitEditing={submit} value={password}
            onChangeText={value => { setPassword(value); setError(null); }} /> : null}
          {registration || !validPassword && password.length > 0 ? (
            <Text style={{ ...caption, color: password.length > 0 && !validPassword ? theme.color.error : caption.color }}>
              密码为 10–128 位。{registration ? "已有无密码账户也可在此设置初始密码。" : ""}
            </Text>
          ) : null}
        </View>}
        {error ? <Text accessibilityRole="alert" selectable style={{ ...theme.typography.body, color: theme.color.error }}>{error}</Text> : null}
        <View style={{ gap: theme.space.xs, alignItems: "center" }}>
          <Button disabled={(mode !== "code" || challenge !== null) && !canSubmit} label={label} loading={pending} loadingLabel="处理中…" onPress={submit} />
          {challenge ? <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", width: "100%", alignItems: "center", gap: theme.space.sm }}>
            <TextAction label="更换邮箱" disabled={pending} onPress={() => reset(mode)} />
            {remaining > 0 ? <Text style={caption}>{remaining} 秒后可重新发送。</Text>
              : <TextAction label="重新发送验证码" disabled={pending} onPress={() => { void run(() => send(challenge.email)); }} />}
          </View> : <View style={{ maxWidth: "100%" }}>
            <TextAction label={registration ? "返回登录" : mode === "code" ? "用密码登录" : "用验证码登录"} disabled={pending}
              onPress={() => reset(mode === "code" ? "password" : "code")} />
          </View>}
        </View>
      </View>}
  </Screen>;
}
