import { useUniqueHome } from "../../src/features/shell/ui/use-return-home";
import { useRouter } from "expo-router";

import { Screen } from "../../src/core/ui/Screen";
import { useAccountProfile } from "../../src/features/account/runtime/AccountProfileProvider";
import { HomeAvatar, HomeScreen } from "../../src/features/shell/ui/HomeScreen";
import { OnboardingGate } from "../../src/features/shell/ui/OnboardingGate";

export default function HomeRoute() {
  useUniqueHome();
  return <OnboardingGate><JourneyMap /></OnboardingGate>;
}

function JourneyMap() {
  const router = useRouter();
  const account = useAccountProfile();
  const avatar = (
    <HomeAvatar
      avatarUri={account.status === "ready" ? account.profile?.avatarUri : undefined}
      onOpen={() => router.push("/(tabs)/profile")}
    />
  );

  return (
    <Screen contentSafeAreaTop testID="journey-map-scroll">
      <HomeScreen
        profileAction={avatar}
        onOpenSample={(id) => {
          router.push({ pathname: "/explore/[journeyId]", params: { journeyId: id } });
        }}
        onOpenScenario={() => router.push({ pathname: "/rooms/choose", params: { scenario: "first-overnight" } })}
      />
    </Screen>
  );
}
