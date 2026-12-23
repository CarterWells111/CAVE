import { fireEvent, render, renderAsync, screen, waitFor } from "@testing-library/react-native";

import EmailAuthRoute from "../../../app/auth/email";
import { InMemoryAppearancePreferencesRepository } from "../../core/design/appearance-preferences";
import { ThemeProvider } from "../../core/design/theme-provider";

const mockBack = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockRequest = jest.fn(async () => ({ challengeId: "challenge-1", expiresInSeconds: 600, resendAfterSeconds: 60 }));
const mockPasswordLogin = jest.fn(async () => undefined);
const mockRegister = jest.fn(async () => undefined);
const mockVerify = jest.fn(async () => undefined);
let mockReturnTo: string | undefined = "/journal/new";
let mockEntry: string | undefined;
let mockFocused = true;
let mockPreviousTab: string | undefined;
let mockPreferences: { ready: boolean; syncStatus: string; preferences: { ageConfirmed: boolean } } | null = null;
let mockAuthStatus: "signedOut" | "signedIn" = "signedOut";

jest.mock("expo-router", () => ({
  useNavigation: () => ({
    getState: () => ({ index: 0 }),
    getParent: () => ({ getState: () => mockPreviousTab ? {
      index: 1, routes: [
        { name: "(tabs)", state: { index: 1, routes: [{ name: "profile" }, { name: mockPreviousTab }] } },
        { name: "auth" },
      ],
    } : { index: 0, routes: [{ name: "auth" }] } }),
  }),
  useFocusEffect: (callback: () => void) => {
    const focused = mockFocused;
    jest.requireActual<typeof import("react")>("react").useEffect(() => {
      if (focused) return callback();
    }, [callback, focused]);
  },
  useLocalSearchParams: () => ({ returnTo: mockReturnTo, entry: mockEntry }),
  useRouter: () => ({ back: mockBack, canGoBack: () => true, push: mockPush, replace: mockReplace }),
}));

jest.mock("./runtime/AuthProvider", () => ({
  useAuth: () => ({
    status: mockAuthStatus,
    requestEmailChallenge: mockRequest,
    verifyEmailChallenge: mockVerify,
    loginWithPassword: mockPasswordLogin,
    registerEmailAccount: mockRegister,
    logout: jest.fn(),
    deleteAccount: jest.fn(),
  }),
}));

jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({
  useAdultDeclaration: () => ({ status: "authorized" }),
}));

jest.mock("../account/runtime/AccountPreferencesProvider", () => ({
  useOptionalAccountPreferences: () => mockPreferences,
}));

beforeEach(() => {
  mockEntry = undefined;
  mockFocused = true;
  mockPreviousTab = undefined;
  mockPreferences = { ready: true, syncStatus: "saved", preferences: { ageConfirmed: true } };
  jest.clearAllMocks();
  mockReturnTo = "/journal/new";
  mockAuthStatus = "signedOut";
});

async function completeLogin() {
  await renderAsync(<ThemeProvider repository={new InMemoryAppearancePreferencesRepository()}><EmailAuthRoute /></ThemeProvider>);
  fireEvent.changeText(await screen.findByLabelText("邮箱地址"), "person@example.com");
  fireEvent.press(screen.getByRole("button", { name: /^(发送|获取)验证码$/u }));
  fireEvent.changeText(await screen.findByLabelText("6 位验证码"), "123456");
  fireEvent.press(screen.getByRole("button", { name: "登录" }));
  await waitFor(() => expect(mockVerify).toHaveBeenCalledWith(
    "challenge-1",
    "123456",
    "person@example.com",
  ));
}

test("a legacy journal request falls back to the profile after login", async () => {
  await completeLogin();

  expect(mockReplace).toHaveBeenCalledWith("/(tabs)/profile");
});

test("falls back to My page instead of honoring an unsupported return path", async () => {
  mockReturnTo = "/settings";
  await completeLogin();

  expect(mockReplace).toHaveBeenCalledWith("/(tabs)/profile");
});

test("returns to My page after an ordinary login without a return path", async () => {
  mockReturnTo = undefined;
  await completeLogin();
  expect(mockReplace).toHaveBeenCalledWith("/(tabs)/profile");
});

test.each([undefined, "index"])("keeps an explicit profile return on cold login or from a different screen: %s", async previousTab => {
  mockReturnTo = "/(tabs)/profile";
  mockPreviousTab = previousTab;
  mockAuthStatus = "signedIn";
  render(<ThemeProvider repository={new InMemoryAppearancePreferencesRepository()}><EmailAuthRoute /></ThemeProvider>);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/(tabs)/profile"));
  expect(mockBack).not.toHaveBeenCalled();
  expect(mockVerify).not.toHaveBeenCalled();
});

test("an already signed-in user can still open account management without being redirected", async () => {
  mockReturnTo = undefined;
  mockAuthStatus = "signedIn";
  render(<ThemeProvider repository={new InMemoryAppearancePreferencesRepository()}><EmailAuthRoute /></ThemeProvider>);
  const settings = await screen.findByRole("button", { name: "前往设置" });
  expect(mockReplace).not.toHaveBeenCalled();
  fireEvent.press(settings);
  expect(mockReplace).toHaveBeenCalledWith("/settings");
});

test.each([true, false])("retains explicitly selected scenario across login, adult confirmed: %s", async (ageConfirmed) => {
  mockReturnTo = "/journey/preface";
  mockEntry = "first-overnight";
  mockAuthStatus = "signedIn";
  mockPreferences = { ready: true, syncStatus: "saved", preferences: { ageConfirmed } };
  render(<EmailAuthRoute />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({
    pathname: "/journey/adult-gate",
    params: { entry: "first-overnight" },
  }));
});

test("ignores unrecognized scenario intent after login", async () => {
  mockReturnTo = "/journey/preface";
  mockEntry = "https://untrusted.invalid";
  mockAuthStatus = "signedIn";
  mockPreferences = { ready: true, syncStatus: "saved", preferences: { ageConfirmed: true } };
  render(<EmailAuthRoute />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/journey/adult-gate"));
});

test.each(["ai", "memory", "rooms"])("login from age confirmation preserves the %s request while waiting for sync", async entry => {
  mockReturnTo = "/journey/adult-gate";
  mockEntry = entry;
  mockAuthStatus = "signedIn";
  mockPreferences = { ready: true, syncStatus: "syncing", preferences: { ageConfirmed: true } };
  const view = render(<EmailAuthRoute />);
  expect(mockReplace).not.toHaveBeenCalled();
  mockPreferences.syncStatus = "saved";
  view.rerender(<EmailAuthRoute />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({
    pathname: "/journey/adult-gate", params: { entry },
  }));
});

test("a covered welcome alias waits for focus before restoring the original entry", async () => {
  mockReturnTo = "/journey/welcome";
  mockEntry = "rooms";
  mockAuthStatus = "signedIn";
  mockFocused = false;
  const view = render(<EmailAuthRoute />);
  expect(mockReplace).not.toHaveBeenCalled();
  mockFocused = true;
  view.rerender(<EmailAuthRoute />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({
    pathname: "/journey/adult-gate", params: { entry: "rooms" },
  }));
});

test.each(["ai", "memory", "rooms"])("a new account must confirm adulthood before resuming %s", async entry => {
  mockReturnTo = "/journey/adult-gate";
  mockEntry = entry;
  mockAuthStatus = "signedIn";
  mockPreferences = { ready: true, syncStatus: "saved", preferences: { ageConfirmed: false } };
  render(<EmailAuthRoute />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({
    pathname: "/journey/adult-gate", params: { entry },
  }));
});

test.each(["/memory", "/(tabs)/rooms", "/(tabs)/ai"])("returns a signed-in user to the requested destination %s", async (destination) => {
  mockReturnTo = destination;
  mockAuthStatus = "signedIn";
  render(<EmailAuthRoute />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(destination));
});

test("restores a pending room invitation after login", async () => {
  mockReturnTo = "/join?invite=opaque_token-1234567890";
  mockAuthStatus = "signedIn";
  mockPreferences = { ready: true, syncStatus: "syncing", preferences: { ageConfirmed: false } };
  const view = render(<EmailAuthRoute />);
  expect(mockReplace).not.toHaveBeenCalled();
  mockPreferences.syncStatus = "saved";
  view.rerender(<EmailAuthRoute />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/join?invite=opaque_token-1234567890"));
});


test.each(["password", "registration"] as const)("returns to memory after %s authentication", async (method) => {
  mockReturnTo = "/memory";
  const view = render(<EmailAuthRoute />);
  fireEvent.press(screen.getByRole("button", { name: method === "password" ? /^(用)?密码登录$/u : /^注册( \/ 设置初始密码)?$/u }));
  fireEvent.changeText(screen.getByLabelText("邮箱地址"), "person@example.com");
  fireEvent.changeText(screen.getByLabelText(method === "password" ? "密码" : "设置密码"), "long password");
  if (method === "password") {
    fireEvent.press(screen.getByRole("button", { name: "登录" }));
    await waitFor(() => expect(mockPasswordLogin).toHaveBeenCalledWith("person@example.com", "long password"));
  } else {
    fireEvent.press(screen.getByRole("button", { name: /^(发送|获取)验证码$/u }));
    fireEvent.changeText(await screen.findByLabelText("6 位验证码"), "123456");
    fireEvent.press(screen.getByRole("button", { name: "注册并登录" }));
    await waitFor(() => expect(mockRegister).toHaveBeenCalledWith("challenge-1", "123456", "person@example.com", "long password"));
  }
  mockAuthStatus = "signedIn";
  view.rerender(<EmailAuthRoute />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/memory"));
  expect(mockReplace).toHaveBeenCalledTimes(1);
});

test.each(["/growth", "/(tabs)/journal", "/journal/new", "/memory?draft=text"])("rejects old or parameterized targets on remount: %s", async destination => {
  mockReturnTo = destination;
  mockAuthStatus = "signedIn";
  render(<ThemeProvider repository={new InMemoryAppearancePreferencesRepository()}><EmailAuthRoute /></ThemeProvider>);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/(tabs)/profile"));
});

test("cancelled AI login cannot reopen chat on a later auth state change", () => {
  mockReturnTo = "/(tabs)/ai";
  const view = render(<EmailAuthRoute />);
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  expect(mockBack).toHaveBeenCalledTimes(1);
  mockAuthStatus = "signedIn";
  view.rerender(<EmailAuthRoute />);
  expect(mockReplace).not.toHaveBeenCalled();
});
