import { fireEvent, render, screen } from "@testing-library/react-native";
import ProfileRoute from "../../../app/(tabs)/profile";
import { CaveActionsContext } from "../cave-bridge";

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn() };
const actions = { openRooms: jest.fn(), openMemory: jest.fn(), openAI: jest.fn(), discussReport: jest.fn() };
const mockGrowth = jest.fn();
let mockAccount = { status: "signedOut" as "signedOut" | "ready", email: undefined as string | undefined, profile: undefined as { displayName: string } | undefined };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter }));
jest.mock("../account/runtime/AccountProfileProvider", () => ({ useAccountProfile: () => mockAccount }));
jest.mock("../growth/use-growth-records", () => ({ useGrowthRecords: () => mockGrowth() }));
beforeEach(() => {
  jest.clearAllMocks();
  mockAccount = { status: "signedOut", email: undefined, profile: undefined };
});

test("the guest profile delegates to the two bridge actions without loading growth or opening AI", () => {
  render(<CaveActionsContext.Provider value={actions}><ProfileRoute /></CaveActionsContext.Provider>);
  fireEvent.press(screen.getByRole("button", { name: "记忆卡片" }));
  fireEvent.press(screen.getByRole("button", { name: "双人空间" }));
  fireEvent.press(screen.getByRole("button", { name: "设置" }));
  expect(actions.openMemory.mock.calls).toEqual([[]]);
  expect(actions.openRooms.mock.calls).toEqual([[]]);
  expect(actions.openAI).not.toHaveBeenCalled();
  expect(mockGrowth).not.toHaveBeenCalled();
  expect(mockRouter.push.mock.calls).toEqual([["/settings"]]);
});

test("retains account sign in and display name", () => {
  const view = render(<ProfileRoute />);
  fireEvent.press(screen.getByRole("button", { name: "邮箱登录" }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/auth/email", params: { returnTo: "/(tabs)/profile" } });
  mockAccount = { status: "ready", email: "person@example.com", profile: { displayName: "阿岚" } };
  view.rerender(<ProfileRoute />);
  expect(screen.getByText("阿岚")).toBeTruthy();
});

test.each([true, false])("back respects available navigation history (%s)", canGoBack => {
  mockRouter.canGoBack.mockReturnValue(canGoBack);
  render(<ProfileRoute />);
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  expect(mockRouter.back).toHaveBeenCalledTimes(canGoBack ? 1 : 0);
  expect(mockRouter.replace.mock.calls).toEqual(canGoBack ? [] : [["/(tabs)"]]);
});
