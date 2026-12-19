import { ActivityIndicator, Text, View } from "react-native";

import { useReducedMotion } from "../design/motion-preferences";
import { useTheme } from "../design/theme-provider";
import { Screen } from "./Screen";

export function LoadingStatus({ message }: { message: string }) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: theme.space.compact }}>
      {!reducedMotion ? <ActivityIndicator accessible={false} color={theme.color.primary} /> : null}
      <Text
        accessible
        role="status"
        accessibilityLiveRegion="polite"
        accessibilityState={{ busy: true }}
        selectable
        style={{ ...theme.typography.caption, color: theme.color.textSecondary, flexShrink: 1, textAlign: "center" }}
      >
        {message}
      </Text>
    </View>
  );
}

export function LoadingScreen({ message }: { message: string }) {
  return <Screen contentContainerStyle={{ justifyContent: "center" }}>
    <LoadingStatus message={message} />
  </Screen>;
}
