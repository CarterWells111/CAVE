import { useLocalSearchParams, useRouter } from "expo-router";

import { getResumePath } from "../../src/features/journey/application/journey-navigation";
import { useOptionalJourneyRuntime } from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { WelcomeScreen } from "../../src/features/journey/ui/pages/WelcomePage";

import { onboardingHref, resolveJourneyEntry } from "../../src/features/shell/application/journey-entry";

export default function WelcomeRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ entry?: string }>();
  const entry = resolveJourneyEntry(params.entry);
  const runtime = useOptionalJourneyRuntime();
  const snapshot = runtime?.snapshot ?? null;
  const resumeAvailable = snapshot?.ageConfirmed === true;
  const resume = () => {
    if (snapshot === null || snapshot.addressPreference === null || !snapshot.prefaceRead) {
      router.replace(onboardingHref("/journey/preface", entry));
      return;
    }
    router.replace(entry === "first-overnight" ? getResumePath(snapshot) : entry === "journal" ? "/(tabs)/journal" : entry === "ai" ? "/(tabs)/ai" : "/(tabs)");
  };
  return (
    <WelcomeScreen
      testID="journey-welcome-scroll"
      onOpenSettings={() => router.push("/settings")}
      onResume={resume}
      onStart={() => router.push(onboardingHref("/journey/adult-gate", entry))}
      resumeAvailable={resumeAvailable}
    />
  );
}
