import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import HomeRoute from "../../../app/(tabs)/journey";
import { createJourneyDraft, type JourneyDraft } from "../journey/domain/types";

const mockPush = jest.fn();
const mockCardsListMetadata = jest.fn();
const mockShellStateLoad = jest.fn();
const mockReplaceActiveReview = jest.fn(async () => undefined);
const mockJournalListRecords = jest.fn();
let mockJournalAccess: {
  status: "locked" | "loading" | "ready" | "error";
  service?: { listRecords: typeof mockJournalListRecords };
} = { status: "locked" };
let mockAccountProfile: {
  status: "signedOut" | "loading" | "ready" | "error";
  profile?: { displayName: string; avatarUri?: string };
  email?: string;
} = { status: "signedOut" };

type MockRuntime = {
  cards: { listMetadata: typeof mockCardsListMetadata };
  replaceActiveReview: typeof mockReplaceActiveReview;
  shellState: { load: typeof mockShellStateLoad };
  snapshot: JourneyDraft | null;
  service: { getSnapshot(): JourneyDraft | null };
};

let mockRuntime: MockRuntime | null = null;

jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({
  useOptionalJourneyRuntime: () => mockRuntime,
  useAdultDeclaration: () => ({ status: mockRuntime ? "authorized" : "public" }),
}));

jest.mock("../journal/runtime/JournalAccessProvider", () => ({
  useJournalAccess: () => mockJournalAccess,
}));

jest.mock("../account/runtime/AccountProfileProvider", () => ({
  useAccountProfile: () => mockAccountProfile,
}));

function authorizedRuntime(snapshot: JourneyDraft | null = null): MockRuntime {
  return {
    cards: { listMetadata: mockCardsListMetadata },
    replaceActiveReview: mockReplaceActiveReview,
    shellState: { load: mockShellStateLoad },
    snapshot,
    service: { getSnapshot: () => snapshot },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCardsListMetadata.mockReset();
  mockShellStateLoad.mockReset();
  mockReplaceActiveReview.mockReset().mockResolvedValue(undefined);
  mockJournalListRecords.mockReset().mockResolvedValue([]);
  mockJournalAccess = { status: "locked" };
  mockAccountProfile = { status: "signedOut" };
  mockRuntime = null;
});

test.each(["locked", "ready"] as const)("map never reads or exposes journals when access is %s", async (status) => {
  mockJournalAccess = { status, service: { listRecords: mockJournalListRecords } };
  mockJournalListRecords.mockResolvedValue([{ title: "私密手记标题" }]);
  mockShellStateLoad.mockResolvedValue({ initialJourneyId: "initial", initialJourneyCompletedAt: "2026-08-28" });
  mockRuntime = authorizedRuntime();
  const view = render(<HomeRoute />);
  await screen.findByText("旅程 01", {}, { timeout: 4000 });
  mockJournalAccess = { status: "locked" };
  view.rerender(<HomeRoute />);
  expect(mockJournalListRecords).not.toHaveBeenCalled();
  expect(mockCardsListMetadata).not.toHaveBeenCalled();
  expect(screen.queryByText("私密手记标题")).toBeNull();
});

test("cold start goes straight to the adult declaration without reading private repositories", () => {
  render(<HomeRoute />);
  expect(screen.getByTestId("adult-gate")).toBeTruthy();
  expect(screen.queryByText("开启旅程")).toBeNull();
  expect(screen.queryByRole("button", { name: "我的" })).toBeNull();
  expect(mockShellStateLoad).not.toHaveBeenCalled();
  expect(mockCardsListMetadata).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
});

test.each([false, true])("both onboarding steps have a scrollable safe area (adult = %s)", adult => {
  if (adult) mockRuntime = authorizedRuntime({
    ...createJourneyDraft({ id: "initial-journey", now: "2026-08-28T12:00:00.000Z" }),
    ageConfirmed: true,
  });
  render(
    <SafeAreaProvider initialMetrics={{
      frame: { height: 400, width: 320, x: 0, y: 0 },
      insets: { bottom: 34, left: 0, right: 0, top: 47 },
    }}>
      <HomeRoute />
    </SafeAreaProvider>,
  );
  const scroll = screen.getByTestId(adult ? "preface-scroll" : "adult-gate-scroll");
  expect(scroll.props.scrollEnabled).not.toBe(false);
  const style = ReactNative.StyleSheet.flatten(scroll.props.contentContainerStyle);
  expect(style.paddingTop).toBeGreaterThanOrEqual(47);
  expect(style.paddingBottom).toBeGreaterThanOrEqual(34);
});

test("an old completion cannot be reused after a public interval on the same repository", async () => {
  const completion = deferred<null>();
  mockShellStateLoad.mockResolvedValueOnce({ initialJourneyId: "completed" }).mockReturnValueOnce(completion.promise);
  const previous = authorizedRuntime();
  mockRuntime = previous;
  const view = render(<HomeRoute />);
  await screen.findByText("旅程 01");
  mockRuntime = null;
  view.rerender(<HomeRoute />);
  expect(screen.getByTestId("adult-gate")).toBeTruthy();
  mockRuntime = previous;
  view.rerender(<HomeRoute />);
  expect(screen.queryByText("旅程 01")).toBeNull();
  await act(async () => completion.resolve(null));
  expect(screen.getByTestId("adult-gate")).toBeTruthy();
  expect(mockShellStateLoad).toHaveBeenCalledTimes(2);
});

test("keeps the authorized home in its page-local loading state until completion resolves", async () => {
  const completion = deferred<null>();
  mockShellStateLoad.mockReturnValueOnce(completion.promise);
  mockRuntime = authorizedRuntime();

  render(<HomeRoute />);

  expect(screen.getByRole("status")).toBeTruthy();
  expect(mockCardsListMetadata).not.toHaveBeenCalled();

  await act(async () => completion.resolve(null));
  expect(await screen.findByTestId("adult-gate")).toBeTruthy();
});

test("shows a retryable completion error and recovers without loading cards", async () => {
  mockShellStateLoad
    .mockRejectedValueOnce(new Error("private completion failure"))
    .mockResolvedValueOnce(null);
  mockRuntime = authorizedRuntime();

  render(<HomeRoute />);

  expect(await screen.findByText("无法确认本机引导状态。你的记录没有因此被删除。")).toBeTruthy();
  expect(screen.queryByText(/private completion failure/u)).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "重试" }));

  expect(await screen.findByTestId("adult-gate")).toBeTruthy();
  expect(mockShellStateLoad).toHaveBeenCalledTimes(2);
  expect(mockCardsListMetadata).not.toHaveBeenCalled();
});

test("resumes an adult-confirmed unfinished journey through the preface", async () => {
  const snapshot = {
    ...createJourneyDraft({ id: "initial-journey", now: "2026-08-28T12:00:00.000Z" }),
    ageConfirmed: true,
  };
  mockShellStateLoad.mockResolvedValueOnce(null);
  mockRuntime = authorizedRuntime(snapshot);

  render(<HomeRoute />);

  expect(await screen.findByTestId("preface-scroll")).toBeTruthy();
  expect(screen.queryByText("继续旅程")).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockCardsListMetadata).not.toHaveBeenCalled();
});

test("renders the map after completion without loading card metadata", async () => {
  mockShellStateLoad.mockResolvedValueOnce({
    initialJourneyId: "initial-journey",
    initialJourneyCompletedAt: "2026-08-28T12:00:00.000Z",
  });
  mockCardsListMetadata.mockResolvedValueOnce([
    { id: "card-1", journeyId: "initial-journey", savedAt: "2026-08-28T12:00:00.000Z" },
  ]);
  mockRuntime = authorizedRuntime();

  render(<HomeRoute />);

  expect(await screen.findByText("旅程 01")).toBeTruthy();
  expect(mockCardsListMetadata).not.toHaveBeenCalled();
  expect(mockShellStateLoad).toHaveBeenCalledTimes(1);
});

test("lets signed-out visitors open their profile without starting login", async () => {
  mockShellStateLoad.mockResolvedValueOnce({
    initialJourneyId: "initial-journey",
    initialJourneyCompletedAt: "2026-08-28T12:00:00.000Z",
  });
  mockCardsListMetadata.mockResolvedValueOnce([]);
  mockRuntime = authorizedRuntime();

  render(<HomeRoute />);

  fireEvent.press(await screen.findByRole("button", { name: "我的" }));
  expect(mockPush).toHaveBeenCalledWith("/(tabs)/profile");
});

test("routes a ready account entry to profile without another login prompt", async () => {
  mockAccountProfile = { status: "ready", profile: { displayName: "阿岚", avatarUri: "file:///avatar.png" }, email: "person@example.com" };
  mockShellStateLoad.mockResolvedValueOnce({
    initialJourneyId: "initial-journey",
    initialJourneyCompletedAt: "2026-08-28T12:00:00.000Z",
  });
  mockCardsListMetadata.mockResolvedValueOnce([]);
  mockRuntime = authorizedRuntime();

  render(<HomeRoute />);

  expect(await screen.findByRole("button", { name: "我的" })).toBeTruthy();
  expect(screen.queryByText("登录")).toBeNull();
  expect(screen.getByTestId("home-account-avatar").props.source).toEqual({ uri: "file:///avatar.png" });
  fireEvent.press(screen.getByRole("button", { name: "我的" }));
  expect(mockPush).toHaveBeenCalledWith("/(tabs)/profile");
});
