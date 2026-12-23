import { fireEvent, render, screen } from "@testing-library/react-native";
import RoomDetailRoute from "../../../../app/rooms/[roomId]";
import { CaveActionsContext } from "../../cave-bridge";
import { takeReportHandoff } from "../application/report-handoff";
import type { Room } from "../domain/room";

const mockNavigate = jest.fn();
const mockGet = jest.fn<Promise<Room>, [string]>();
let mockAccountId = "first";
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ roomId: "legacy" }),
  useRouter: () => ({ push: mockNavigate, replace: mockNavigate, canGoBack: () => false }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));
jest.mock("../../auth/runtime/AuthProvider", () => ({
  useAuth: () => ({ accountId: mockAccountId, status: "signedIn" }),
}));
jest.mock("../../account/runtime/AccountPreferencesProvider", () => ({ useOptionalAccountPreferences: () => null }));
jest.mock("../../journey/runtime/JourneyRuntimeProvider", () => ({
  useAdultDeclaration: () => ({ status: "authorized" }),
  useOptionalJourneyRuntime: () => null,
}));
jest.mock("../../../config/gateway", () => ({ getGatewayUrl: () => "https://example.invalid" }));
jest.mock("../infrastructure/room-api-client", () => ({
  ...jest.requireActual("../infrastructure/room-api-client"),
  createRoomApiClient: () => ({ get: mockGet }),
}));
jest.mock("../infrastructure/save-room-report-image", () => ({ saveRoomReportImage: jest.fn() }));

const sections = { commonAndDifferences: "共同点", adviceForBoth: "双方建议", nextSteps: "下一步建议" };
const report = {
  status: "ready" as const, scenarioId: "first-overnight", sections: { ...sections, evidence: ["A.boundary"] }, privateNotes: "不要传递",
};
const room: Room = {
  id: "legacy", scenarioId: "adjust", status: "reported", participantCount: 2, myAnswers: { boundary: "合成原文" },
  myCompleted: true, partnerCompleted: true, reportConsent: true, report,
};
const actions = { openAI: jest.fn(), openMemory: jest.fn(), openRooms: jest.fn(), discussReport: jest.fn() };
function route() {
  return <CaveActionsContext.Provider value={actions}><RoomDetailRoute /></CaveActionsContext.Provider>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAccountId = "first";
  mockGet.mockResolvedValue(room);
});

test.each([
  { scenarioId: "adjust" as const, title: "调整靠近" },
  { scenarioId: "pause" as const, title: "说出暂停" },
])("only an explicit discussion sends the displayed legacy $scenarioId report to private AI, once per tap gesture", async ({ scenarioId, title }) => {
  mockGet.mockResolvedValueOnce({ ...room, scenarioId });
  render(route());
  const discuss = await screen.findByRole("button", { name: "聊一聊" });
  expect(screen.getByText(title)).toBeTruthy();
  expect(screen.getByText(sections.nextSteps)).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "查看我的回答" }));
  expect(screen.getByLabelText("边界的回答")).toHaveProp("value", "合成原文");
  expect(actions.discussReport).not.toHaveBeenCalled();
  fireEvent.press(discuss);
  fireEvent.press(discuss);
  expect(actions.discussReport.mock.calls).toStrictEqual([[{ status: "ready", scenarioId, sections }]]);
  expect(actions.openAI).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(takeReportHandoff("ai", mockAccountId)).toBeNull();
  expect(takeReportHandoff("journal", mockAccountId)).toBeNull();
});

test.each<Partial<Room>>([
  { reportConsent: false }, { myCompleted: false }, { partnerCompleted: false }, { id: "other" },
  { report: { status: "paused", message: "暂停" } }, { report: { status: "insufficient", message: "待补充" } },
])("a non-ready or unauthorized report cannot be discussed %#", async (change) => {
  mockGet.mockResolvedValueOnce({ ...room, ...change });
  render(route());
  await screen.findByText("调整靠近");
  expect(screen.queryByText(sections.nextSteps)).toBeNull();
  expect(screen.queryByRole("button", { name: "聊一聊" })).toBeNull();
  expect(actions.discussReport).not.toHaveBeenCalled();
});

test("account changes clear the report before the new account's room loads", async () => {
  const view = render(route());
  await screen.findByRole("button", { name: "聊一聊" });
  mockAccountId = "second";
  mockGet.mockResolvedValueOnce({ ...room, status: "ended" });
  view.rerender(route());
  expect(screen.queryByText(sections.nextSteps)).toBeNull();
  expect(screen.queryByRole("button", { name: "聊一聊" })).toBeNull();
  await screen.findByText("房间已终止，不能继续作答或生成报告。");
  expect(actions.discussReport).not.toHaveBeenCalled();
});
