import { EmailChallengeRequestSchema, PasswordSchema, type EmailChallengeAccepted } from "@cave/contracts";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, Text, type TextInput, View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { Button } from "../../../core/ui/Button";
import { Card } from "../../../core/ui/Card";
import { HelpText, PageHeader } from "../../../core/ui/page-header";
import { Screen } from "../../../core/ui/Screen";
import { TextAction } from "../../../core/ui/text-action";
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

function LoginMethods({ mode, disabled, onChange }: {
  mode: Mode;
  disabled: boolean;
  onChange: (mode: Mode) => void;
}) {
  const theme = useTheme();
  const [focused, setFocused] = useState<Mode | null>(null);
  return <View style={{
    flexDirection: "row", flexWrap: "wrap", gap: theme.space.xs, padding: theme.space.xs,
    backgroundColor: theme.color.surfaceMuted, borderRadius: theme.radius.control,
  }}>
    {(["code", "password"] as const).map(method => {
      const selected = mode === method;
      return <Pressable
        key={method}
        accessibilityRole="button"
        accessibilityState={{ selected, disabled }}
        disabled={disabled}
        onFocus={() => setFocused(method)}
        onBlur={() => setFocused(null)}
        onPress={() => { if (!selected) onChange(method); }}
        style={({ pressed }) => ({
          flexGrow: 1, flexBasis: 110, alignItems: "center", justifyContent: "center",
          minHeight: theme.size.minimumTouchTarget, padding: theme.space.sm,
          borderRadius: theme.radius.sm,
          backgroundColor: pressed ? theme.color.surfacePressed : selected ? theme.color.surface : "transparent",
          borderWidth: theme.border.width, borderColor: selected ? theme.color.primary : "transparent",
          outlineColor: theme.color.focus, outlineWidth: focused === method ? theme.border.focusWidth : 0,
        })}
      >
        <Text style={{ ...theme.typography.button, textAlign: "center", color: selected ? theme.color.primary : theme.color.textSecondary }}>
          {method === "code" ? "验证码登录" : "密码登录"}
        </Text>
      </Pressable>;
    })}
  </View>;
}

export function EmailAuthScreen(props: Props) {
  const theme = useTheme();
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
  const label = challenge ? registration ? "注册并登录" : "登录" : mode === "password" ? "登录" : "发送验证码";
  const signedOut = props.status === "signedOut";
  return <Screen contentSafeAreaTop keyboardDismissMode="interactive" scrollResetKey={challenge ? "verify" : mode}>
    <PageHeader title={signedOut && registration ? "注册或设置密码" : "邮箱账户"} onBack={props.onBack}
      help={<HelpText>邮箱用于登录和账户安全。成年确认与界面称呼会保存到账号。记忆卡片会随账号同步，对话历史只保存在本机。</HelpText>} />
    {props.status === "loading" ? <Text accessibilityLiveRegion="polite" style={caption}>正在确认登录状态…</Text>
      : !signedOut ? <Card accessible={false}>
        <Text accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.color.text }}>
          {props.status === "offline" ? "已登录（当前离线）" : "已登录"}
        </Text>
        <Text style={caption}>可在设置中管理个人资料和账号安全。</Text>
        <Button label="前往设置" onPress={props.onSettings} />
      </Card> : <View style={{ gap: theme.space.lg }}>
        {!challenge && !registration ? <LoginMethods mode={mode} disabled={pending} onChange={reset} /> : null}
        {challenge ? <View key="verify" style={{ gap: theme.space.md }}>
          <View style={{ gap: theme.space.xs }}>
            <Text selectable style={{ ...theme.typography.body, color: theme.color.text }}>验证码已发送至 {challenge.email}</Text>
            <Text style={caption}>
              {challenge.accepted.expiresInSeconds % 60 === 0
                ? challenge.accepted.expiresInSeconds / 60 + " 分钟"
                : challenge.accepted.expiresInSeconds + " 秒"}内有效。无论邮箱是否已注册，提示都相同。
            </Text>
          </View>
          <AuthField label="6 位验证码" autoFocus autoComplete="one-time-code" inputMode="numeric"
            returnKeyType="done" onSubmitEditing={submit} editable={!pending}
            onChangeText={value => { setCode(value.replace(/\D/gu, "").slice(0, 6)); setError(null); }}
            style={{ fontVariant: ["tabular-nums"], letterSpacing: 4 }} value={code} />
        </View> : <View key="credentials" style={{ gap: theme.space.md }}>
          <AuthField label="邮箱地址" autoComplete="email" inputMode="email" editable={!pending}
            returnKeyType={mode === "code" ? "done" : "next"}
            onBlur={() => setCheckedEmail(true)}
            onSubmitEditing={() => mode === "code" ? submit() : passwordInput.current?.focus()}
            onChangeText={value => { setEmail(value); setError(null); }}
            placeholder="name@example.com" value={email}
            {...(checkedEmail && address && !validEmail ? { warning: "请检查邮箱格式，例如 name@example.com。" } : {})} />
          {mode !== "code" ? <View style={{ gap: theme.space.xs }}>
            <AuthField key={mode} ref={passwordInput} label={registration ? "设置密码" : "密码"} password
              autoComplete={registration ? "new-password" : "current-password"} editable={!pending}
              returnKeyType="done" onSubmitEditing={submit} value={password}
              onChangeText={value => { setPassword(value); setError(null); }} />
            <Text style={{ ...caption, color: password.length > 0 && !validPassword ? theme.color.error : caption.color }}>
              密码需为 10–128 位，保留输入的空格。
            </Text>
          </View> : null}
          {registration ? <Text style={caption}>验证邮箱后即可注册。已有无密码账户也可在这里设置初始密码。</Text> : null}
        </View>}
        {error ? <Text accessibilityRole="alert" selectable style={{ ...theme.typography.body, color: theme.color.error }}>{error}</Text> : null}
        <View style={{ gap: theme.space.sm }}>
          <Button disabled={!canSubmit} label={label} loading={pending} loadingLabel="处理中…" onPress={submit} />
          {challenge ? <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: theme.space.sm }}>
            <TextAction label="更换邮箱" disabled={pending} onPress={() => reset(mode)} />
            {remaining > 0 ? <Text style={caption}>{remaining} 秒后可重新发送。</Text>
              : <TextAction label="重新发送验证码" disabled={pending} onPress={() => { void run(() => send(challenge.email)); }} />}
          </View> : <View style={{ alignItems: "center" }}>
            <View style={{ maxWidth: "100%" }}>
              <TextAction label={registration ? "返回登录" : "注册 / 设置初始密码"} disabled={pending}
                onPress={() => reset(registration ? "code" : "register")} />
            </View>
            <Text style={caption}>邮箱仅用于登录和账户安全。</Text>
          </View>}
        </View>
      </View>}
  </Screen>;
}
