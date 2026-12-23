import { Stack, usePathname } from "expo-router";

import { shouldEnableJourneyNativeBackGesture } from "../../src/features/journey/application/journey-navigation";
import {
  JourneyNavigationLockProvider,
  useJourneyNavigationLock,
} from "../../src/features/journey/ui/journey-navigation-lock";
import { OnboardingGate } from "../../src/features/shell/ui/OnboardingGate";

const onboardingRoutes = new Set(["welcome", "adult-gate", "preface"]);

function JourneyNavigator() {
  const { locked } = useJourneyNavigationLock();
  const pathname = usePathname();
  return (
    <Stack
      screenLayout={({ route, children }) => onboardingRoutes.has(route.name)
        ? children
        : <OnboardingGate>{children}</OnboardingGate>}
      screenOptions={{
        gestureEnabled: shouldEnableJourneyNativeBackGesture(pathname, locked),
        headerShown: false,
      }}
    />
  );
}

export default function JourneyLayout() {
  return (
    <JourneyNavigationLockProvider>
      <JourneyNavigator />
    </JourneyNavigationLockProvider>
  );
}
