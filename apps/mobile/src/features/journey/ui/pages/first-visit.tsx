import { Platform, Text, View } from "react-native";

import { useTheme } from "../../../../core/design/theme-provider";
import { CaveLogo } from "../../../cave-ai-ui/CaveLauncher";

export const heading = {
  fontFamily: Platform.select({ ios: "Songti SC", android: "serif" }),
  fontSize: 25,
  lineHeight: 35,
  fontWeight: "600",
  letterSpacing: 0.4,
} as const;

export function FirstVisitBrand({ withLogo = true }: { withLogo?: boolean }) {
  const { color, space, typography } = useTheme();
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: space.sm, flexShrink: 1 }}>
      {withLogo ? <CaveLogo size={28} /> : null}
      <Text style={{ ...typography.caption, flexShrink: 1, fontWeight: "600", color: color.primary, letterSpacing: 1.5 }}>
        CAVE 内界
      </Text>
    </View>
  );
}

export function LogoOrbit({ compact }: { compact: boolean }) {
  const { color } = useTheme();
  const scale = compact ? 0.76 : 1;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ height: 200 * scale, width: "100%", alignItems: "center", justifyContent: "center" }}
    >
      {[
        { width: 143, height: 130, rotate: "-23deg", opacity: 0.18 },
        { width: 188, height: 163, rotate: "29deg", opacity: 0.12 },
        { width: 231, height: 198, rotate: "-10deg", opacity: 0.09 },
      ].map(({ width, height, rotate, opacity }) => (
        <View key={rotate} style={{
          position: "absolute", width: width * scale, height: height * scale,
          borderColor: color.primary, borderWidth: 1, opacity, transform: [{ rotate }],
          borderTopLeftRadius: width * scale * 0.51, borderTopRightRadius: width * scale * 0.44,
          borderBottomLeftRadius: width * scale * 0.37, borderBottomRightRadius: width * scale * 0.46,
        }} />
      ))}
      <CaveLogo size={Math.round(99 * scale)} />
    </View>
  );
}
