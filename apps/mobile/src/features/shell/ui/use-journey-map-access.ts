import { createContext, useContext, useCallback, useEffect, useMemo, useState } from "react";

import type { JourneyRuntimeContextValue } from "../../journey/runtime/JourneyRuntimeProvider";
import { hasJourneyOnboarding } from "../application/journey-entry";

type AccessStatus = "onboarding" | "loading" | "error" | "ready";
type Runtime = JourneyRuntimeContextValue | null;
type CompletionRead = {
  source: { shellState: JourneyRuntimeContextValue["shellState"] };
  attempt: number;
  status: AccessStatus;
};

// Onboarding, not completion of the scenario, unlocks the map. Completion is
// only the legacy fallback for users whose finished draft has been cleared.
function useLocalJourneyMapAccess(runtime: Runtime) {
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<CompletionRead | null>(null);
  const onboarded = hasJourneyOnboarding(runtime?.snapshot);
  const shellState = runtime?.snapshot === null ? runtime.shellState : null;
  // A restored account may reuse the same repository after sign-out or deletion.
  // Only a continuous period without a draft may reuse its completion result.
  const generation = runtime?.runAndRefresh;
  const source = useMemo(() => shellState && { shellState, generation }, [shellState, generation]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!source) return;
    let active = true;
    void source.shellState.load().then(
      (completion) => {
        if (active) setRead({ source, attempt, status: completion === null ? "onboarding" : "ready" });
      },
      () => { if (active) setRead({ source, attempt, status: "error" }); },
    );
    return () => { active = false; };
  }, [attempt, source]);

  const status: AccessStatus = onboarded ? "ready"
    : !source ? "onboarding"
      : read?.source === source && read.attempt === attempt ? read.status : "loading";
  return { status, retry };
}

export const JourneyMapAccessContext = createContext<ReturnType<typeof useLocalJourneyMapAccess> | null>(null);

export function useJourneyMapAccess(runtime: Runtime) {
  const shared = useContext(JourneyMapAccessContext);
  const local = useLocalJourneyMapAccess(shared ? null : runtime);
  return shared ?? local;
}
