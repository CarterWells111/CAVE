import { useContext, useRef, useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { useTheme } from "../../../../core/design/theme-provider";
import { HelpText, PageHelp } from "../../../../core/ui/page-header";
import { useEffectiveAddressPreference } from "../../../account/runtime/AccountPreferencesProvider";
import { JourneyAction } from "../components/JourneyAction";
import { FirstVisitBrand, heading, LogoOrbit } from "./first-visit";

type AdultGatePageProps = {
  onConfirmAdult(): void | Promise<void>;
  onUnderage(): void | Promise<void>;
  onSignIn?: (() => void) | undefined;
};

export function AdultGatePage({ onConfirmAdult, onUnderage }: AdultGatePageProps) {
  const address = useEffectiveAddressPreference();
  const { color, size, space, typography } = useTheme();
  const { height, width, fontScale } = useWindowDimensions();
  const insets = useContext(SafeAreaInsetsContext);
  // Reserve the parent Screen's vertical padding and safe area before adding decoration.
  const available = height - 2 * space.xl - (insets?.top ?? 0) - (insets?.bottom ?? 0);
  const brandOnly = available < 400 || available / fontScale < 440;
  const compact = height < 660 || width <= 330 || fontScale > 1.3;
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  const runDecision = async (action: () => void | Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await action();
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  return (
    <View style={{ flexGrow: 1, gap: brandOnly ? space.sm : compact ? space.md : space.lg }} testID="adult-gate">
      <View style={{ minHeight: size.minimumTouchTarget, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <FirstVisitBrand withLogo={brandOnly} />
        <PageHelp title="成年确认">
          <HelpText>这是由{address}在本机作出的自我声明，不是身份或年龄核验。内界不收集生日或证件。</HelpText>
          <HelpText>选择先保存在本机，登录后可同步到账号。可在「我的」设置中调整。</HelpText>
        </PageHelp>
      </View>
      <View style={{ flexGrow: 1, justifyContent: "center", gap: compact ? space.md : space.xl, paddingBottom: brandOnly ? 0 : space.sm }}>
        {brandOnly ? null : <LogoOrbit compact={compact} />}
        <View style={{ gap: space.sm }}>
          <Text accessibilityRole="header" style={{ ...heading, color: color.text, textAlign: "center" }}>
            {address}已年满 18 岁吗？
          </Text>
          <Text style={{ ...typography.caption, color: color.textSecondary, textAlign: "center" }}>
            由{address}本人确认，无需提供生日或证件。
          </Text>
        </View>
      </View>
      <View style={{ gap: space.xs }}>
        <JourneyAction
          disabled={pending}
          errorMessage="确认暂时无法保存，请重试。"
          label="我已年满 18 岁"
          loadingLabel="正在继续…"
          onAction={() => runDecision(onConfirmAdult)}
        />
        <View style={{ alignItems: "center" }}>
          <JourneyAction
            compact
            disabled={pending}
            errorMessage="暂时无法继续，请重试。"
            label="我未满 18 岁"
            loadingLabel="正在继续…"
            onAction={() => runDecision(onUnderage)}
          />
        </View>
      </View>
    </View>
  );
}
