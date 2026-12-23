import type { Href } from "expo-router";
import { roomReturnPath } from "../../rooms/application/room-return-path";
import { protectedDestination } from "../application/journey-entry";

type ExpoRouter = ReturnType<(typeof import("expo-router"))["useRouter"]>;

export function backOrHome(router: Pick<ExpoRouter, "back" | "canGoBack" | "replace">): void {
  if (router.canGoBack()) router.back();
  else router.replace("/(tabs)");
}

// The onboarding flow additionally waits for the account's age preference.
export function loginReturnDestination(value: unknown): Href | null {
  if (value === "/(tabs)/profile" || value === "/(tabs)/ai") return value;
  if (value === "/memory") return protectedDestination("memory");
  return roomReturnPath(value) as Href | null;
}
