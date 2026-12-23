import { Stack } from "expo-router";

import { ExploreAccessGate } from "../../src/features/shell/ui/explore-access-gate";

export default function ExploreLayout() {
  return (
    <ExploreAccessGate>
      <Stack
        screenLayout={({ children }) => <ExploreAccessGate>{children}</ExploreAccessGate>}
        screenOptions={{ headerShown: false, gestureEnabled: false }}
      />
    </ExploreAccessGate>
  );
}
