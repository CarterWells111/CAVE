import { fireEvent, render, screen } from "@testing-library/react-native";

import PracticeRoute from "../../../app/(tabs)/practice";
import ProfileRoute from "../../../app/(tabs)/profile";
import ReviewsRoute from "../../../app/(tabs)/reviews";

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockCardsListMetadata = jest.fn();
const mockReviewsListMetadata = jest.fn();
const mockShellStateLoad = jest.fn();
const mockReplaceActiveReview = jest.fn(async () => undefined);
let mockAuthorized = false;
let mockRuntime: unknown | null = null;

jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (callback: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({
  useAdultDeclaration: () => ({ status: mockAuthorized ? "authorized" : "public" }),
  useOptionalJourneyRuntime: () => mockRuntime,
}));

jest.mock("../account/runtime/AccountProfileProvider", () => ({
  useAccountProfile: () => ({
    status: "signedOut",
    error: null,
    retry: jest.fn(),
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockCardsListMetadata.mockReset();
  mockReviewsListMetadata.mockReset();
  mockShellStateLoad.mockReset();
  mockReplaceActiveReview.mockReset().mockResolvedValue(undefined);
  mockAuthorized = false;
  mockRuntime = null;
});

test("legacy reviews redirects home without reading private shell state", () => {
  render(<ReviewsRoute />);
  expect(mockReplace).toHaveBeenCalledWith("/(tabs)");
  expect(mockShellStateLoad).not.toHaveBeenCalled();
});

test("shows signed-out profile without archive reads", () => {
  render(<ProfileRoute />);

  expect(screen.getByRole("button", { name: "记忆卡片" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "双人空间" })).toBeTruthy();
  expect(screen.queryByText(/手记|回顾|成长记录|沟通卡/u)).toBeNull();
  expect(screen.queryByText("还没有历史回顾")).toBeNull();
  expect(mockCardsListMetadata).not.toHaveBeenCalled();
  expect(mockReviewsListMetadata).not.toHaveBeenCalled();

  fireEvent.press(screen.getByRole("button", { name: "设置" }));
  expect(mockPush).toHaveBeenCalledWith("/settings");
});

test("practice returns to the journey landing until age is confirmed", () => {
  render(<PracticeRoute />);
  expect(mockReplace).toHaveBeenCalledWith("/(tabs)");
  expect(mockPush).not.toHaveBeenCalled();
});

test("keeps authorized preset-practice destinations session-only", () => {
  mockAuthorized = true;
  render(<PracticeRoute />);

  fireEvent.press(screen.getByRole("button", { name: "开始说出暂停" }));
  fireEvent.press(screen.getByRole("button", { name: "开始调整靠近" }));

  expect(mockPush.mock.calls).toEqual([
    [{ pathname: "/practice/session", params: { scenario: "pause" } }],
    [{ pathname: "/practice/session", params: { scenario: "adjust" } }],
  ]);
  expect(mockShellStateLoad).not.toHaveBeenCalled();
  expect(mockCardsListMetadata).not.toHaveBeenCalled();
  expect(mockReviewsListMetadata).not.toHaveBeenCalled();
});

test("legacy reviews redirect does not replace an active draft", () => {
  mockRuntime = { shellState: { load: mockShellStateLoad }, replaceActiveReview: mockReplaceActiveReview };
  render(<ReviewsRoute />);
  expect(mockReplace).toHaveBeenCalledWith("/(tabs)");
  expect(mockReplaceActiveReview).not.toHaveBeenCalled();
  expect(mockShellStateLoad).not.toHaveBeenCalled();
});
