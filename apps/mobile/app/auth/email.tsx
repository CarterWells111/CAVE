import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useRef } from "react";
import { useOptionalAccountPreferences } from "../../src/features/account/runtime/AccountPreferencesProvider";

import { useAuth } from "../../src/features/auth/runtime/AuthProvider";
import { EmailAuthScreen } from "../../src/features/auth/ui/EmailAuthScreen";
import { useAdultDeclaration } from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { PreferenceActivationError } from "../../src/features/shell/ui/PreferenceActivationError";
import { backOrHome, loginReturnDestination } from "../../src/features/shell/ui/safe-navigation";
import { onboardingHref, resolveJourneyEntry } from "../../src/features/shell/application/journey-entry";

export default function EmailAuthRoute() {
  const router = useRouter();
  const navigation = useNavigation();
  const { returnTo, entry: requestedEntry } = useLocalSearchParams<{ returnTo?: string; entry?: string }>();
  const entry = resolveJourneyEntry(requestedEntry);
  const auth = useAuth();
  const preferences = useOptionalAccountPreferences();
  const adult = useAdultDeclaration();
  const returned = useRef(false);
  const destination = loginReturnDestination(returnTo);
  const onboarding = returnTo === "/journey/adult-gate" || returnTo === "/journey/preface" || returnTo === "/journey/welcome";
  const requiresPreferences = onboarding || (destination !== null && destination !== "/(tabs)/profile");
  const focused = useRef(false);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    return () => { focused.current = false; };
  }, []));
  useFocusEffect(useCallback(() => {
    if (returned.current || auth.status !== "signedIn") return;
    // A direct visit without a return request is also used for account management.
    if (returnTo === undefined) return;
    if (requiresPreferences) {
      // Do not start a second declaration during the switch from guest to account.
      if (!preferences?.ready || preferences.syncStatus === "pending" || preferences.syncStatus === "syncing") return;
      if (preferences.preferences.ageConfirmed && adult.status !== "authorized") return;
    }
    returned.current = true;
    // Replacing the auth stack with a second profile would require two back
    // presses. Only pop when that exact screen is immediately underneath.
    if (destination === "/(tabs)/profile" && navigation.getState()?.index === 0) {
      const root = navigation.getParent()?.getState();
      const previous = root?.routes[root.index - 1];
      const tabs = previous?.name === "(tabs)" ? previous.state : undefined;
      if (tabs?.index !== undefined && tabs.routes[tabs.index]?.name === "profile") {
        router.back();
        return;
      }
    }
    router.replace(onboarding ? onboardingHref("/journey/adult-gate", entry) : destination ?? "/(tabs)/profile");
  }, [adult.status, auth.status, destination, entry, navigation, onboarding, preferences, requiresPreferences, returnTo, router]));
  const completeLogin = () => {
    if (!focused.current || returned.current || onboarding || destination) return;
    returned.current = true;
    router.replace("/(tabs)/profile");
  };
  if (auth.status === "signedIn" && requiresPreferences && preferences?.error && !preferences.ready) {
    return <PreferenceActivationError onRetry={preferences.retry} />;
  }
  return <EmailAuthScreen
    onBack={() => { returned.current = true; backOrHome(router); }}
    onSettings={() => router.replace("/settings")}
    onRequestEmail={auth.requestEmailChallenge}
    onPasswordLogin={async (email, password) => { await auth.loginWithPassword(email, password); completeLogin(); }}
    onRegister={async (challengeId, code, email, password) => { await auth.registerEmailAccount(challengeId, code, email, password); completeLogin(); }}
    onVerifyCode={async (challengeId, code, email) => {
      await auth.verifyEmailChallenge(challengeId, code, email);
      completeLogin();
    }}
    status={auth.status}
  />;
}
