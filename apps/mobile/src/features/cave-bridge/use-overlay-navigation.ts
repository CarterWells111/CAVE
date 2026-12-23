import { usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CaveActions, OverlayProps, PanelSize, ReadyReport } from "./index";

type VisiblePanel = Exclude<PanelSize, "closed">;
type Suspended = { origin: string; size: VisiblePanel; departed: boolean };
type Panel = { owner: string | null; size: PanelSize; suspended?: Suspended };

// Keep the navigator mounted when authentication changes. The account associated
// with an open panel must match even during the render preceding effect cleanup.
export function useOverlayNavigation(
  owner: string | null,
  onOpen: () => void,
  onDiscuss: (report: ReadyReport) => void,
  checking = false,
  waitingForProfile = false,
) {
  const router = useRouter();
  const path = usePathname();
  const [state, set] = useState<Panel>({ owner, size: "closed" });
  const size = owner && state.owner === owner && !checking ? state.size : "closed";
  const hidden = path === "/underage-exit" || path.startsWith("/auth/") ||
    path === "/journey/adult-gate" || path === "/journey/welcome" || path === "/journey/preface" || path === "/ai";

  useEffect(() => {
    set(current => current.owner === owner ? current : { owner, size: "closed" });
  }, [owner]);

  useEffect(() => {
    const pending = state.suspended;
    if (!pending || !owner || owner !== state.owner) return;
    if (pending.origin !== path && !pending.departed) {
      set({ ...state, suspended: { ...pending, departed: true } });
    } else if (!hidden && pending.departed && pending.origin === path) {
      set({ owner, size: pending.size });
    }
  }, [hidden, owner, path, state]);

  const change = useCallback((next: PanelSize) => {
    if (next !== "closed" && (!owner || checking)) {
      router.push("/(tabs)/ai");
      return;
    }
    if (next !== "closed" && size === "closed") onOpen();
    set({ owner, size: next });
  }, [checking, onOpen, owner, router, size]);

  const suspend = useCallback(() => {
    if (size !== "closed") set({ owner, size: "closed", suspended: { origin: path, size, departed: false } });
  }, [owner, path, size]);

  const actions = useMemo<CaveActions>(() => ({
    canDiscuss: !!owner && !checking && !waitingForProfile,
    openAI: () => change("half"),
    openMemory: id => {
      if (path === "/memory" && !id) {
        set({ owner, size: "closed" });
        return;
      }
      if (path === "/memory") set({ owner, size: "closed" });
      else suspend();
      router.push(id && owner ? { pathname: "/memory", params: { id } } : "/memory");
    },
    openRooms: () => {
      if (path === "/rooms") {
        set({ owner, size: "closed" });
        return;
      }
      suspend();
      router.push("/(tabs)/rooms");
    },
    discussReport: report => {
      if (!owner || checking || waitingForProfile || report.status !== "ready") return;
      // Never forward room metadata, drafts, or private answers.
      const { commonAndDifferences, adviceForBoth, nextSteps } = report.sections;
      set({ owner, size: "half" });
      onDiscuss({
        status: "ready", ...(report.scenarioId ? { scenarioId: report.scenarioId } : {}),
        sections: { commonAndDifferences, adviceForBoth, nextSteps },
      });
    },
  }), [change, checking, onDiscuss, owner, path, router, suspend, waitingForProfile]);

  const navigation: Pick<OverlayProps, "panel" | "onPanelChange" | "onOpenMemory" | "onOpenRooms"> = {
    panel: size, onPanelChange: change, onOpenMemory: actions.openMemory, onOpenRooms: actions.openRooms,
  };
  return { actions, navigation, hidden };
}
