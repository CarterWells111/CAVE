import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { useOptionalAuth } from "../../src/features/auth/runtime/AuthProvider";

import { useJourneyRuntime } from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { JourneyGuidedScrollScreen } from "../../src/features/journey/ui/guided-scroll-screen";
import { PrefacePage } from "../../src/features/journey/ui/pages/preface-page";

import { onboardingHref, protectedDestination, resolveJourneyEntry } from "../../src/features/shell/application/journey-entry";
import { getResumePath } from "../../src/features/journey/application/journey-navigation";

export default function PrefaceRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ entry?: string }>();
  const entry = resolveJourneyEntry(params.entry);
  const runtime = useJourneyRuntime();
  const auth = useOptionalAuth();
  const eligible = runtime.snapshot?.ageConfirmed === true;
  const completed = eligible && runtime.snapshot?.prefaceRead === true;
  const replacedDestination = useRef<string | null>(null);
  const destination = entry === "first-overnight" ? getResumePath(runtime.snapshot) : protectedDestination(entry) ?? "/(tabs)";

  useEffect(() => {
    if (!eligible) {
      if (replacedDestination.current === "/journey/welcome") return;
      replacedDestination.current = "/journey/welcome";
      router.replace(onboardingHref("/journey/welcome", entry));
      return;
    }
    if (completed) {
      if (replacedDestination.current === destination) return;
      replacedDestination.current = destination;
      router.replace(destination);
      return;
    }
    replacedDestination.current = null;
  }, [completed, destination, eligible, entry, router]);

  if (!eligible || completed) return null;
  return (
    <JourneyGuidedScrollScreen resetKey="preface">
      <PrefacePage
        actionLabel={entry === "map" ? "我已了解，选择旅程" : "我已了解，开始旅程"}
        legacyAddress={runtime.snapshot?.addressPreference}
        onSignIn={auth?.status === "signedOut" ? () => router.replace({ pathname: "/auth/email", params: { returnTo: "/journey/preface", ...(entry !== "map" ? { entry } : {}) } }) : undefined}
        onConfirm={() => runtime.runAndRefresh(() => runtime.service.dispatch({ type: "set-preface-read", read: true }))}
      />
    </JourneyGuidedScrollScreen>
  );
}
