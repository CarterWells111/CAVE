import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, Image, Text, View } from "react-native";
import { useReducedMotion } from "../design/motion-preferences";
import { darkTheme } from "../design/theme";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro resolves the native splash asset at bundle time.
const splashIcon = require("../../../assets/splash-icon.png");

// Keep the native splash mark centered while account and appearance state is restored.
export function StartupScreen() {
  const reducedMotion = useReducedMotion();
  const { color, space, typography } = darkTheme;
  return (
    <View style={{ flex: 1, backgroundColor: "#1B0D1F", alignItems: "center", justifyContent: "center" }}>
      <StatusBar style="light" />
      <View style={{ flex: 1 }} />
      <Image
        accessible={false}
        fadeDuration={0}
        resizeMode="contain"
        source={splashIcon}
        style={{ width: 200, height: 200, maxHeight: "50%" }}
      />
      <View style={{ flex: 1, paddingHorizontal: space.lg, gap: space.md }}>
        <Text
          accessibilityLiveRegion="polite"
          accessibilityState={{ busy: true }}
          style={{ ...typography.caption, color: color.textSecondary, textAlign: "center" }}
        >
          正在打开内界 CAVE…
        </Text>
        {!reducedMotion ? <ActivityIndicator accessible={false} color={color.primary} /> : null}
      </View>
    </View>
  );
}
