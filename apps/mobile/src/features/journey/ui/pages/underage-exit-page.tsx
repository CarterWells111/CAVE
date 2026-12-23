import { Text, View } from "react-native";

import { useTheme } from "../../../../core/design/theme-provider";
import { useEffectiveAddressPreference } from "../../../account/runtime/AccountPreferencesProvider";
import { FirstVisitBrand, heading } from "./first-visit";

export function UnderageExitPage() {
  const { color, space, typography } = useTheme();
  const address = useEffectiveAddressPreference();
  return (
    <View style={{ flexGrow: 1, gap: space.lg }} testID="underage-exit">
      <FirstVisitBrand />
      <View style={{ flexGrow: 1, justifyContent: "center", gap: space.md }}>
        <Text accessibilityRole="header" style={{ ...heading, color: color.text, textAlign: "center" }}>
          内界仅向成年人开放
        </Text>
        <Text selectable style={{ ...typography.caption, color: color.textSecondary, textAlign: "center" }}>
          {address}未满 18 岁，暂时无法继续。{"\n"}请关闭应用。
        </Text>
      </View>
    </View>
  );
}
