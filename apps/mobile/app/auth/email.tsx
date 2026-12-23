import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { useOptionalAccountPreferences } from "../../src/features/account/runtime/AccountPreferencesProvider";

import { useAuth } from "../../src/features/auth/runtime/AuthProvider";
import { EmailAuthScreen } from "../../src/features/auth/ui/EmailAuthScreen";
import { useAdultDeclaration } from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { backOrHome, loginReturnDestination } from "../../src/features/shell/ui/safe-navigation";
import { onboardingHref, protectedDestination, resolveJourneyEntry } from "../../src/features/shell/application/journey-entry";

export default function EmailAuthRoute() {
  const router = useRouter();
  const { returnTo, entry: requestedEntry } = useLocalSearchParams<{ returnTo?: string; entry?: string }>();
  const entry = resolveJourneyEntry(requestedEntry);
  const auth = useAuth();
  const preferences = useOptionalAccountPreferences();
  const adult = useAdultDeclaration();
  const returned = useRef(false);
  const destination = loginReturnDestination(returnTo);
  const onboarding = returnTo === "/journey/adult-gate" || returnTo === "/journey/preface";
  useEffect(() => {
    if (returned.current || auth.status !== "signedIn") return;
    if (!onboarding) {
      // Without a return request this page doubles as account management.
      if (returnTo === undefined) return;
      returned.current = true;
      router.replace(destination ?? "/(tabs)/profile");
      return;
    }
    if (preferences === null || !preferences.ready) return;
    if (preferences.syncStatus === "pending" || preferences.syncStatus === "syncing") return;
    if (preferences.preferences.ageConfirmed && adult.status !== "authorized") return;
    returned.current = true;
    router.replace(preferences.preferences.ageConfirmed
      ? protectedDestination(entry) ?? onboardingHref("/journey/preface", entry)
      : onboardingHref("/journey/adult-gate", entry));
  }, [adult.status, auth.status, destination, entry, onboarding, preferences, returnTo, router]);
  const completeLogin = () => {
    if (returned.current || onboarding || destination) return;
    returned.current = true;
    router.replace("/(tabs)/profile");
  };
  return <EmailAuthScreen
    adultAuthorized={adult.status === "authorized"}
    onAdultGate={() => router.push(onboardingHref("/journey/adult-gate", entry))}
    onBack={() => { returned.current = true; backOrHome(router); }}
    onDeleteAccount={() => router.push("/auth/delete-account")}
    onLogout={async () => { await auth.logout(); router.replace("/settings"); }}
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
