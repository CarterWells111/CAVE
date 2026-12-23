import { useLocalSearchParams, useRouter } from "expo-router";

import { useAdultDeclaration, useOptionalJourneyRuntime } from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { onboardingHref, prepareFirstOvernight } from "../../src/features/shell/application/journey-entry";
import { isCreatableRoomScenarioId } from "../../src/features/rooms/domain/room";
import { RoomChoicePage } from "../../src/features/rooms/ui/room-pages";
import { Screen } from "../../src/core/ui/Screen";
import { ErrorState } from "../../src/core/ui/ErrorState";

export default function RoomChoiceRoute() {
  const { scenario } = useLocalSearchParams<{ scenario?: string }>();
  if (!isCreatableRoomScenarioId(scenario)) return <Screen><ErrorState title="未找到情景" message="请从双人空间重新选择。" /></Screen>;
  return <Content scenario={scenario} />;
}

function Content({ scenario }: { scenario: "first-overnight" }) {
  const runtime = useOptionalJourneyRuntime();
  const adult = useAdultDeclaration();
  const router = useRouter();
  return <RoomChoicePage scenarioId={scenario} onDuo={() => router.push({ pathname: "/rooms/start", params: { scenario } })} onSingle={async () => {
    if (adult.status === "authorized" && runtime) router.push(await prepareFirstOvernight(runtime));
    else router.push(onboardingHref("/journey/adult-gate", "first-overnight"));
  }} />;
}
