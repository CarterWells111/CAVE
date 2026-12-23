import type { RoomReport, RoomScenarioId } from "./room";

export const REPORT_SECTION_TITLES = ["共同点与差异", "给你们的建议", "接下来的建议"] as const;
export const REPORT_ROLE_NOTE = "A 是房间发起人，B 是受邀者。";

export function formatRoomReport(report: RoomReport): string {
  if (report.status !== "ready") return report.message;
  return [
    `${REPORT_SECTION_TITLES[0]}\n${REPORT_ROLE_NOTE}\n${report.sections.commonAndDifferences}`,
    `${REPORT_SECTION_TITLES[1]}\n${report.sections.adviceForBoth}`,
    `${REPORT_SECTION_TITLES[2]}\n${report.sections.nextSteps}`,
  ].join("\n\n");
}

// Build the private chat payload explicitly. Room snapshots can contain answers,
// invitation tokens and other metadata that are never part of the shared report.
export function visibleReportForDiscussion(report: Extract<RoomReport, { status: "ready" }>, scenarioId: RoomScenarioId) {
  const { commonAndDifferences, adviceForBoth, nextSteps } = report.sections;
  return { status: "ready", scenarioId, sections: { commonAndDifferences, adviceForBoth, nextSteps } } as const;
}
