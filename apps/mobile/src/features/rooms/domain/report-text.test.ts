import { formatRoomReport, visibleReportForDiscussion } from "./report-text";

const report = { status: "ready" as const, sections: {
  commonAndDifferences: "双方都愿意先吃饭，但对是否留宿的决定时间不同。",
  adviceForBoth: "先讨论结束时间和暂停方式，留意每个人是否有自由拒绝的空间。",
  nextSteps: "先定晚饭安排；是否留宿之后再分别确认。具体结束时间仍未确定。",
} };

test("shared report has exactly three visible sections", () => {
  const text = formatRoomReport(report);
  expect(text.split("\n\n")).toHaveLength(3);
  expect(text).toContain("共同点与差异\n");
  expect(text).toContain("A 是房间发起人，B 是受邀者。");
  expect(text).toContain("给你们的建议\n");
  expect(text).toContain("接下来的建议\n");
  expect(text).not.toContain("evidence");
  expect(text).not.toContain("可以说：");
});

test("discussion takes the scenario from the room and copies only the three displayed sections", () => {
  const annotated = {
    ...report, scenarioId: "first-overnight", myAnswers: { expectation: "私密回答" }, inviteToken: "synthetic",
    sections: { ...report.sections, evidence: ["A.expectation"], notes: "内部备注" },
  };
  const payload = visibleReportForDiscussion(annotated, "pause");
  expect(payload).toStrictEqual({ ...report, scenarioId: "pause" });
  expect(payload.sections).not.toBe(annotated.sections);
});
