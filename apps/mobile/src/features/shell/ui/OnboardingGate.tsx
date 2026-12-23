import { useReturnHome } from "./use-return-home";
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useCallback, useRef, type PropsWithChildren } from "react";

import { ErrorState } from "../../../core/ui/ErrorState";
import { Screen } from "../../../core/ui/Screen";
import { useOptionalAccountPreferences } from "../../account/runtime/AccountPreferencesProvider";
import { getResumePath } from "../../journey/application/journey-navigation";
import {
  useAdultDeclaration, useOptionalJourneyRuntime, type JourneyRuntimeContextValue,
} from "../../journey/runtime/JourneyRuntimeProvider";
import { JourneyGuidedScrollScreen } from "../../journey/ui/guided-scroll-screen";
import { AdultGatePage } from "../../journey/ui/pages/adult-gate-page";
import { PrefacePage } from "../../journey/ui/pages/preface-page";
import { onboardingHref, protectedDestination, resolveJourneyEntry, type JourneyEntry } from "../application/journey-entry";
import { PreferenceActivationError } from "./PreferenceActivationError";
import { ShellLoading } from "./shell-ui-components";
import { useJourneyMapAccess } from "./use-journey-map-access";

function AdultStep({ runtime }: { runtime: JourneyRuntimeContextValue | null }) {
  const router = useRouter();
  const adultDeclaration = useAdultDeclaration();
  const preferences = useOptionalAccountPreferences();
  const deciding = useRef(false);

  async function decide(adult: boolean) {
    if (deciding.current) return;
    deciding.current = true;
    try {
      if (adult) {
        await (runtime === null
          ? adultDeclaration.confirmAdult()
          : runtime.runAndRefresh(() => adultDeclaration.confirmAdult()));
      } else {
        await preferences?.change({ ageConfirmed: false });
        router.replace("/underage-exit");
      }
    } catch (error) {
      deciding.current = false;
      throw error;
    }
  }

  return (
    <Screen contentSafeAreaTop testID="adult-gate-scroll">
      <AdultGatePage onConfirmAdult={() => decide(true)} onUnderage={() => decide(false)} />
    </Screen>
  );
}

function PrefaceStep({ runtime }: { runtime: JourneyRuntimeContextValue }) {
  const saving = useRef(false);
  return (
    <JourneyGuidedScrollScreen contentSafeAreaTop testID="preface-scroll" resetKey="preface">
      <PrefacePage
        actionLabel="我已了解"
        legacyAddress={runtime.snapshot?.addressPreference}
        onConfirm={async () => {
          if (saving.current) return;
          saving.current = true;
          try {
            await runtime.runAndRefresh(() => runtime.service.dispatch({ type: "set-preface-read", read: true }));
          } catch (error) {
            saving.current = false;
            throw error;
          }
        }}
      />
    </JourneyGuidedScrollScreen>
  );
}

// Only a focused, explicit onboarding route navigates. A covered screen must
// never replace the active deep link when its declaration state changes.
function Forward({ href }: { href: Href }) {
  const router = useRouter();
  const returnHome = useReturnHome();
  const sent = useRef(false);
  useFocusEffect(useCallback(() => {
    if (sent.current) return;
    sent.current = true;
    if (href === "/(tabs)") returnHome();
    else router.replace(href);
  }, [href, returnHome, router]));
  return null;
}

function destination(entry: JourneyEntry, runtime: JourneyRuntimeContextValue): Href {
  if (entry === "first-overnight") {
    return runtime.snapshot ? getResumePath(runtime.snapshot)
      : { pathname: "/rooms/choose", params: { scenario: "first-overnight" } };
  }
  return protectedDestination(entry) ?? "/(tabs)";
}

type Stage = "adult-gate" | "preface";

export function OnboardingRoute({ stage }: { stage: Stage }) {
  const params = useLocalSearchParams<{ entry?: string }>();
  return <OnboardingGate route={{ stage, entry: resolveJourneyEntry(params.entry) }} />;
}

// Present the steps in-place for map and deep links so the destination, query
// parameters and back stack stay intact. The route itself mounts only on success.
export function OnboardingGate({ children, route }: PropsWithChildren<{ route?: { stage: Stage; entry: JourneyEntry } }>) {
  const runtime = useOptionalJourneyRuntime();
  const access = useJourneyMapAccess(runtime);
  const preferences = useOptionalAccountPreferences();
  if (preferences?.error && !preferences.ready) return <PreferenceActivationError onRetry={preferences.retry} />;
  const reconciling = !runtime && preferences && (!preferences.ready || preferences.preferences.ageConfirmed);
  if (access.status === "loading" || reconciling) return <Screen contentSafeAreaTop><ShellLoading /></Screen>;
  if (access.status === "error") return (
    <Screen contentSafeAreaTop>
      <ErrorState title="暂时无法打开旅程" message="无法确认本机引导状态。你的记录没有因此被删除。" actionLabel="重试" onAction={access.retry} />
    </Screen>
  );
  if (runtime && access.status === "ready") {
    return route ? <Forward key={route.entry} href={destination(route.entry, runtime)} /> : children;
  }
  if (runtime?.snapshot?.ageConfirmed) {
    return route?.stage === "adult-gate"
      ? <Forward key="preface" href={onboardingHref("/journey/preface", route.entry)} />
      : <PrefaceStep runtime={runtime} />;
  }
  return route?.stage === "preface"
    ? <Forward key="adult" href={onboardingHref("/journey/adult-gate", route.entry)} />
    : <AdultStep runtime={runtime} />;
}
