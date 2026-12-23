import { Stack, useFocusEffect } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useCallback } from "react";
import { BackHandler } from "react-native";

import { Screen } from "../src/core/ui/Screen";
import { UnderageExitPage } from "../src/features/journey/ui/pages/underage-exit-page";

export default function UnderageExitRoute() {
  usePreventRemove(true, () => {});
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => listener.remove();
  }, []));
  return (
    <Screen>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <UnderageExitPage />
    </Screen>
  );
}
