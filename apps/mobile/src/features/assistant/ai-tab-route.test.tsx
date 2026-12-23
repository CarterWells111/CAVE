import { fireEvent, render, screen } from "@testing-library/react-native";
import AiTabRoute from "../../../app/(tabs)/ai";

const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockPush = jest.fn();
const mockOpenAI = jest.fn();
const mockDiscussReport = jest.fn();
let mockFocused = true;
let mockHistory = true;
let mockAdultStatus = "authorized";
let mockStatus = "signedIn";
let mockAccount: string | undefined;
let mockReady = true;
let mockSync = "saved";
let mockAge = true;
let mockError = false;

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, back: mockBack, canGoBack: () => mockHistory }),
  useFocusEffect: (callback: () => void) => {
    const React = jest.requireActual<typeof import("react")>("react");
    const focused = mockFocused;
    React.useEffect(() => { if (focused) callback(); }, [callback, focused]);
  },
}));
jest.mock("../auth/runtime/AuthProvider", () => ({
  useOptionalAuth: () => ({ status: mockStatus, accountId: mockAccount }),
}));
jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({
  useAdultDeclaration: () => ({ status: mockAdultStatus }),
}));
jest.mock("../account/runtime/AccountPreferencesProvider", () => ({
  useOptionalAccountPreferences: () => ({
    ready: mockReady, syncStatus: mockSync, preferences: { ageConfirmed: mockAge }, error: mockError,
  }),
}));
jest.mock("../cave-bridge", () => ({
  useCaveActions: () => ({ openAI: mockOpenAI, discussReport: mockDiscussReport }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockFocused = mockHistory = mockReady = true;
  mockAge = true;
  mockError = false;
  mockSync = "saved";
  mockAdultStatus = "authorized";
  mockStatus = "signedIn";
  mockAccount = "demo";
});

test.each(["signedIn", "signedOut"])("an undeclared %s visitor is sent to age confirmation before chat", status => {
  mockStatus = status;
  mockHistory = false;
  mockAdultStatus = "public";
  mockAge = false;
  render(<AiTabRoute />);
  expect(mockReplace).toHaveBeenCalledWith({ pathname: "/journey/adult-gate", params: { entry: "ai" } });
  expect(mockOpenAI).not.toHaveBeenCalled();
});

test("a remote revocation wins over a cached age declaration during account synchronization", () => {
  mockSync = "pending";
  const view = render(<AiTabRoute />);
  mockSync = "syncing";
  view.rerender(<AiTabRoute />);
  expect(screen.getByText("正在确认访问权限…")).toBeTruthy();
  expect(mockBack).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
  mockSync = "saved";
  mockAge = false;
  view.rerender(<AiTabRoute />);
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/journey/adult-gate", params: { entry: "ai" } });
  expect(mockOpenAI).not.toHaveBeenCalled();
});

test("the panel waits for the current owner's restored declaration without asking again", () => {
  mockAdultStatus = "public";
  const view = render(<AiTabRoute />);
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockOpenAI).not.toHaveBeenCalled();
  mockAdultStatus = "authorized";
  view.rerender(<AiTabRoute />);
  expect(mockOpenAI).toHaveBeenCalledTimes(1);
});

test("a failed preference load can be dismissed without opening chat after recovery", () => {
  mockReady = false;
  mockError = true;
  const view = render(<AiTabRoute />);
  expect(screen.getByText("暂时无法确认访问权限")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  mockReady = true;
  mockError = false;
  view.rerender(<AiTabRoute />);
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockOpenAI).not.toHaveBeenCalled();
});

test("a guest resumes the panel through email login without leaving a second redirect in history", () => {
  mockStatus = "signedOut";
  mockAccount = undefined;
  const view = render(<AiTabRoute />);
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/auth/email", params: { returnTo: "/(tabs)/ai" } });
  mockStatus = "signedIn";
  mockAccount = "next-account";
  view.rerender(<AiTabRoute />);
  expect(mockOpenAI).not.toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledTimes(1);
});

test("an unfocused, loading or changing account cannot open a panel", () => {
  mockFocused = false;
  const view = render(<AiTabRoute />);
  mockFocused = true;
  mockStatus = "loading";
  view.rerender(<AiTabRoute />);
  mockStatus = "signedIn";
  mockReady = false;
  view.rerender(<AiTabRoute />);
  expect(mockOpenAI).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  mockReady = true;
  view.rerender(<AiTabRoute />);
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockOpenAI).not.toHaveBeenCalled();
});

test.each(["signedIn", "offline"])("a confirmed %s account opens only the floating panel once and restores the source", status => {
  mockStatus = status;
  const view = render(<AiTabRoute />);
  view.rerender(<AiTabRoute />);
  expect(mockOpenAI.mock.calls).toEqual([[]]);
  expect(mockDiscussReport).not.toHaveBeenCalled();
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockReplace).not.toHaveBeenCalled();
  expect(view.toJSON()).toBeNull();
});

test("a direct link opens a clean panel on the home page", () => {
  mockHistory = false;
  render(<AiTabRoute />);
  expect(mockOpenAI.mock.calls).toEqual([[]]);
  expect(mockReplace).toHaveBeenCalledWith("/(tabs)");
  expect(mockBack).not.toHaveBeenCalled();
});
