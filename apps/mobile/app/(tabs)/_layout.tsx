import { Stack } from "expo-router";

// Retain existing route URLs while keeping a real back stack for transient routes.
export default function JourneyStackLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
