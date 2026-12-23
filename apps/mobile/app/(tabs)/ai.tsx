import { type Href, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef } from "react";

import { Screen } from "../../src/core/ui/Screen";
import { PageHeader } from "../../src/core/ui/page-header";
import { useOptionalAccountPreferences } from "../../src/features/account/runtime/AccountPreferencesProvider";
import { useOptionalAuth } from "../../src/features/auth/runtime/AuthProvider";
import { useCaveActions } from "../../src/features/cave-bridge";
import { useAdultDeclaration } from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { onboardingHref } from "../../src/features/shell/application/journey-entry";
import { backOrHome } from "../../src/features/shell/ui/safe-navigation";

// This route only resumes the floating panel. It never reads drafts or report payloads.
export default function AiTabRoute() {
  const router = useRouter();
  const auth = useOptionalAuth();
  const preferences = useOptionalAccountPreferences();
  const adult = useAdultDeclaration();
  const actions = useCaveActions();
  const handled = useRef(false);
  // Account activation exposes local preferences before the remote age decision
  // and before the journey runtime has restored the current owner's declaration.
  const waiting = auth?.status === "loading" || (preferences !== null && (
    !preferences.ready || preferences.syncStatus === "pending" || preferences.syncStatus === "syncing"
    || (preferences.preferences.ageConfirmed && adult.status !== "authorized")
  ));

  useFocusEffect(useCallback(() => {
    if (handled.current || waiting) return;
    // Replacing across layouts would remove the entire (tabs) stack, including
    // the page that requested the panel. Pop only this relay before pushing.
    const continueAt = (href: Href) => {
      if (!router.canGoBack()) return router.replace(href);
      router.back();
      router.push(href);
    };
    if (adult.status !== "authorized" || preferences?.preferences.ageConfirmed === false) {
      handled.current = true;
      continueAt(onboardingHref("/journey/adult-gate", "ai"));
      return;
    }
    handled.current = true;
    if (!auth?.accountId || auth.status === "signedOut") {
      continueAt({ pathname: "/auth/email", params: { returnTo: "/(tabs)/ai" } });
      return;
    }
    actions?.openAI();
    backOrHome(router);
  }, [actions, adult.status, auth?.accountId, auth?.status, preferences, router, waiting]));

  if (waiting) {
    return <Screen contentSafeAreaTop>
      <PageHeader title={preferences?.error ? "暂时无法确认访问权限" : "正在确认访问权限…"}
        onBack={() => { handled.current = true; backOrHome(router); }} />
    </Screen>;
  }
  return null;
}
