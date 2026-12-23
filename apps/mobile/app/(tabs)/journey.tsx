import { useRouter } from "expo-router";

import { Screen } from "../../src/core/ui/Screen";
import { useAccountProfile } from "../../src/features/account/runtime/AccountProfileProvider";
import { getResumePath } from "../../src/features/journey/application/journey-navigation";
import { useOptionalJourneyRuntime } from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { WelcomeScreen } from "../../src/features/journey/ui/pages/WelcomePage";
import { HomeAvatar, HomeScreen } from "../../src/features/shell/ui/HomeScreen";
import { useJourneyMapAccess } from "../../src/features/shell/ui/use-journey-map-access";

export default function HomeRoute() {
  const router = useRouter();
  const runtime = useOptionalJourneyRuntime();
  const account = useAccountProfile();
  const access = useJourneyMapAccess(runtime);
  const avatar = (
    <HomeAvatar
      avatarUri={account.status === "ready" ? account.profile?.avatarUri : undefined}
      onOpen={() => router.push("/(tabs)/profile")}
    />
  );

  if (access.status === "onboarding") {
    const snapshot = runtime?.snapshot ?? null;
    const resume = () => {
      if (snapshot === null || snapshot.addressPreference === null || !snapshot.prefaceRead) {
        router.push("/journey/preface");
        return;
      }
      router.push(getResumePath(snapshot));
    };
    return (
      <WelcomeScreen
        testID="first-run-home-scroll"
        profileAction={avatar}
        onResume={resume}
        onStart={() => router.push("/journey/adult-gate")}
        resumeAvailable={snapshot?.ageConfirmed === true}
      />
    );
  }

  return (
    <Screen contentSafeAreaTop testID="journey-map-scroll">
      <HomeScreen
        profileAction={avatar}
        loadState={access.status}
        onRetry={access.retry}
        onOpenSample={(id) => {
          router.push({ pathname: "/explore/[journeyId]", params: { journeyId: id } });
        }}
        onOpenScenario={() => router.push({ pathname: "/rooms/choose", params: { scenario: "first-overnight" } })}
      />
    </Screen>
  );
}
