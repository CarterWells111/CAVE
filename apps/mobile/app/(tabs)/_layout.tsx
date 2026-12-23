import { Stack } from "expo-router";
import { OnboardingGate } from "../../src/features/shell/ui/OnboardingGate";

// The home screen owns its gate, and retired links only redirect home.
const homeOrPublic = new Set(["index", "journey", "profile", "journal", "reviews"]);

// Retain existing route URLs while keeping a real back stack for transient routes.
export default function JourneyStackLayout() {
  return <Stack
    screenOptions={{ headerShown: false }}
    screenLayout={({ route, children }) => homeOrPublic.has(route.name)
      ? children
      : <OnboardingGate>{children}</OnboardingGate>}
  />;
}
