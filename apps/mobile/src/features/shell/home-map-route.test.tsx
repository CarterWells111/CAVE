import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useEffect as mockUseEffect } from "react";
import HomeRoute from "../../../app/(tabs)/journey";
import { createJourneyDraft, type JourneyDraft } from "../journey/domain/types";

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockCards = jest.fn();
const mockJournal = jest.fn();
const mockShellLoad = jest.fn();
const mockReplaceReview = jest.fn();
const mockConfirmAdult = jest.fn();
const mockGetSnapshot = jest.fn();
const mockRunAndRefresh = jest.fn(async (action: () => Promise<unknown>) => action());
let mockRuntime: ReturnType<typeof runtime> | null = null;
let mockAccount = { status: "signedOut" as "signedOut" | "ready" | "loading", profile: { displayName: "阿岚" } };
jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  useRouter: () => mockRouter, useFocusEffect: (callback: () => (() => void) | undefined) => mockUseEffect(() => callback(), [callback]) }));
jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({ useOptionalJourneyRuntime: () => mockRuntime, useAdultDeclaration: () => ({ status: mockRuntime ? "authorized" : "public" }) }));
jest.mock("../account/runtime/AccountProfileProvider", () => ({ useAccountProfile: () => mockAccount }));
jest.mock("../journal/runtime/JournalAccessProvider", () => ({ useJournalAccess: () => ({ status: "ready", service: { listRecords: mockJournal } }) }));

function runtime(snapshot: JourneyDraft | null = null) {
  mockGetSnapshot.mockReturnValue(snapshot);
  return { snapshot, shellState: { load: mockShellLoad }, cards: { listMetadata: mockCards },
    replaceActiveReview: mockReplaceReview, runAndRefresh: mockRunAndRefresh,
    service: { confirmAdult: mockConfirmAdult, getSnapshot: mockGetSnapshot } };
}
function onboarded() {
  return { ...createJourneyDraft({ id: "existing", now: "2026-09-04T12:00:00.000Z" }), ageConfirmed: true, addressPreference: "妳" as const, prefaceRead: true };
}
const completed = { initialJourneyId: "completed", initialJourneyCompletedAt: "2026-09-04T12:00:00.000Z" };
beforeEach(() => {
  jest.clearAllMocks(); mockRuntime = null;
  mockAccount = { status: "signedOut", profile: { displayName: "阿岚" } };
  mockShellLoad.mockReset().mockResolvedValue(null);
  mockConfirmAdult.mockReset().mockResolvedValue(undefined);
  mockRunAndRefresh.mockImplementation(async (action) => action());
});

test("onboarding unlocks the map without completing the scenario or loading private records", async () => {
  mockRuntime = runtime(onboarded()); render(<HomeRoute />);
  expect(await screen.findByText("旅程 01")).toBeTruthy();
  expect(screen.getByText("旅程 07")).toBeTruthy();
  expect(screen.getByText("第一次过夜")).toBeTruthy();
  expect(screen.queryByText("当前沟通草稿")).toBeNull();
  expect(mockCards).not.toHaveBeenCalled(); expect(mockJournal).not.toHaveBeenCalled();
  expect(mockReplaceReview).not.toHaveBeenCalled();
});
test("an active unread notice cannot use an earlier completion to unlock the map", () => {
  mockRuntime = runtime({ ...onboarded(), prefaceRead: false, addressPreference: null });
  mockShellLoad.mockResolvedValue(completed);
  render(<HomeRoute />);
  expect(mockShellLoad).not.toHaveBeenCalled();
  expect(screen.queryByText("旅程 01")).toBeNull();
  expect(screen.getByTestId("preface-scroll")).toBeTruthy();
  expect(mockRouter.push).not.toHaveBeenCalled();
});

test("a confirmed guest who read the notice can open the map without an explicit address", () => {
  mockRuntime = runtime({ ...onboarded(), addressPreference: null });
  render(<HomeRoute />);
  expect(screen.getByText("旅程 01")).toBeTruthy();
  expect(mockShellLoad).not.toHaveBeenCalled();
});

test("completed users see map with no active draft", async () => {
  mockRuntime = runtime(); mockShellLoad.mockResolvedValue(completed); render(<HomeRoute />);
  expect(await screen.findByText("旅程 01")).toBeTruthy();
  expect(mockConfirmAdult).not.toHaveBeenCalled(); expect(mockCards).not.toHaveBeenCalled(); expect(mockJournal).not.toHaveBeenCalled();
});
test("opening a sample never replaces or initializes scenario data", async () => {
  const draft = onboarded(); mockRuntime = runtime(draft); render(<HomeRoute />);
  fireEvent.press(await screen.findByRole("button", { name: "打开旅程 05，边界与选择" }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/explore/[journeyId]", params: { journeyId: "journey-04" } });
  expect(mockConfirmAdult).not.toHaveBeenCalled(); expect(mockReplaceReview).not.toHaveBeenCalled(); expect(mockRuntime.snapshot).toBe(draft);
});
test("scenario entry opens the shared choice without reading or initializing a private draft", async () => {
  mockRuntime = runtime(onboarded()); render(<HomeRoute />);
  fireEvent.press(await screen.findByRole("button", { name: "体验第一次过夜" }));
  await act(async () => undefined);
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/rooms/choose", params: { scenario: "first-overnight" } });
  expect(mockConfirmAdult).not.toHaveBeenCalled(); expect(mockReplaceReview).not.toHaveBeenCalled();
});
test("revocation hides an already displayed map", async () => {
  mockRuntime = runtime(onboarded()); const view = render(<HomeRoute />); await screen.findByText("旅程 01");
  mockRuntime = null; view.rerender(<HomeRoute />);
  expect(screen.queryByText("旅程 01")).toBeNull(); expect(screen.getByTestId("adult-gate")).toBeTruthy();
});
test("switching accounts clears the previous avatar without blocking profile access", async () => {
  mockRuntime = runtime(onboarded());
  const profile = { displayName: "阿岚", avatarUri: "file:///avatar.png" };
  mockAccount = { status: "ready", profile };
  const view = render(<HomeRoute />);
  expect(await screen.findByTestId("home-account-avatar")).toBeTruthy();
  for (const status of ["loading", "signedOut"] as const) {
    mockAccount = { status, profile };
    view.rerender(<HomeRoute />);
    expect(screen.queryByTestId("home-account-avatar")).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: "我的" }));
  }
  expect(mockRouter.push.mock.calls).toEqual([["/(tabs)/profile"], ["/(tabs)/profile"]]);
});

test("the home map contains only the seven journeys and the overnight scenario", async () => {
  mockRuntime = runtime(onboarded());
  render(<HomeRoute />);
  await screen.findByText("旅程 01");
  for (let i = 1; i <= 7; ++i) expect(screen.getByText("旅程 0" + i)).toBeTruthy();
  expect(screen.getByRole("button", { name: "体验第一次过夜" })).toBeTruthy();
  expect(screen.queryByTestId("journey-map-tools")).toBeNull();
  expect(screen.queryByText(/旅程工具|沟通练习|问问 AI|主题探索：|内界手记/u)).toBeNull();
  expect(screen.queryByRole("tab")).toBeNull();
});
