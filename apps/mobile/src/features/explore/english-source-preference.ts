import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const key = "explore.skipEnglishSourcePrompt.v1";
// Shared by all journey screens, including screens remounted after a route change.
let acknowledged = false;

export function shouldShowEnglishPrompt() {
  if (acknowledged) return false;
  try {
    const value = Platform.OS === "web" ? localStorage.getItem(key) : SecureStore.getItem(key);
    return value !== "1";
  } catch {
    return true;
  }
}

export function acknowledgeEnglishPrompt(remember: boolean) {
  acknowledged = true;
  if (!remember) return;
  try {
    if (Platform.OS === "web") localStorage.setItem(key, "1");
    else SecureStore.setItem(key, "1", { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  } catch {
    // If device storage is unavailable the choice still lasts for this session.
  }
}
