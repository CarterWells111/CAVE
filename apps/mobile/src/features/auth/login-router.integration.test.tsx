import type { AuthSessionResponse } from "@cave/contracts";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { router } from "expo-router";
import { useEffect } from "react";
import { AppState, Text } from "react-native";

import RootLayout from "../../../app/_layout";
import UnderageExitRoute from "../../../app/underage-exit";
import AuthLayout from "../../../app/auth/_layout";
import EmailAuthRoute from "../../../app/auth/email";
import TabsLayout from "../../../app/(tabs)/_layout";
import AiRoute from "../../../app/(tabs)/ai";
import AdultGateRoute from "../../../app/journey/adult-gate";
import JourneyLayout from "../../../app/journey/_layout";
import MemoryRoute from "../../../app/memory/index";
import { useAuth, type AuthDependencies } from "./runtime/AuthProvider";
import { AccountPreferencesService } from "../account/application/account-preferences-service";
import { composeJourneyRuntime } from "../journey/runtime/journey-runtime";
import { InMemoryCommunicationCardRepository, InMemoryJourneyDraftRepository } from "../journey/infrastructure/in-memory-journey-repositories";
import { InMemoryAppearancePreferencesRepository } from "../../core/design/appearance-preferences";
import { useJourneyRuntime } from "../journey/runtime/JourneyRuntimeProvider";

let mockDependencies: AuthDependencies;
let mockRuntime: ReturnType<typeof composeJourneyRuntime>;
let mockPreferences: AccountPreferencesService;
jest.mock("./runtime/expo-auth-dependencies", () => ({ createExpoAuthDependencies: () => mockDependencies }));
jest.mock("../journey/runtime/default-journey-runtime", () => ({ createExpoJourneyRuntime: async () => mockRuntime }));
jest.mock("../account/infrastructure/expo-account-preferences", () => ({ createExpoAccountPreferencesService: () => mockPreferences }));
jest.mock("../account/infrastructure/expo-account-profile-dependencies", () => ({
  createExpoAccountProfileRepository: () => ({ load: async () => ({ displayName: "", avatarUri: null }) }),
}));

const accountId = "cb02004c-7b5b-4680-9b16-8a6a33511bc9";
const requestId = "7cbbc0f9-9d12-4b08-9741-75bbb399e7c6";
const now = "2026-09-04T12:00:00.000Z";
let profileMounts = 0;
const Root = RootLayout;
beforeEach(() => {
  jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline test"));
});
afterEach(() => { jest.restoreAllMocks(); });
function Profile() {
  const auth = useAuth();
  useEffect(() => { profileMounts += 1; }, []);
  return <Text>{auth.status === "signedIn" ? "已登录的我的页面" : "游客我的页面"}</Text>;
}
const Home = () => <Text>首页</Text>;
function PrivatePage() {
  useJourneyRuntime();
  return <Text>受限旅程页面</Text>;
}

function setup(ageConfirmed = true) {
  jest.clearAllMocks();
  profileMounts = 0;
  let encoded: string | null = null;
  let declared = false;
  mockPreferences = new AccountPreferencesService({ get: async () => encoded, set: async (value) => { encoded = value; } });
  const appearance = new InMemoryAppearancePreferencesRepository();
  const loadAppearance = jest.spyOn(appearance, "load");
  mockRuntime = composeJourneyRuntime({
    mode: "expo-go-demo", persistence: "memory-only", drafts: new InMemoryJourneyDraftRepository(), cards: new InMemoryCommunicationCardRepository(),
    clipboard: { setStringAsync: async () => undefined }, createId: () => "login-test", now: () => now, appearancePreferences: appearance,
    adultDeclaration: { hasAdultDeclaration: async () => declared, recordAdultDeclaration: async () => { declared = true; }, deleteAdultDeclaration: async () => { declared = false; }, hasPendingLocalDataDeletion: async () => false },
  });
  const session: AuthSessionResponse = {
    contractVersion: "1", requestId, account: { id: accountId },
    session: { accessToken: `cave_at_${"a".repeat(43)}`, refreshToken: `cave_rt_${"r".repeat(43)}`, accessExpiresAt: "2026-09-04T12:15:00.000Z", refreshExpiresAt: "2026-10-04T12:00:00.000Z" },
  };
  mockDependencies = {
    api: {
      requestEmailChallenge: jest.fn(async () => ({ contractVersion: "1" as const, requestId, challengeId: requestId, expiresInSeconds: 600, resendAfterSeconds: 60 })),
      loginWithPassword: jest.fn(async () => session), registerEmailAccount: jest.fn(async () => session), loginEmailChallenge: jest.fn(async () => session),
      verifyEmailChallenge: jest.fn(async () => session), refresh: jest.fn(async () => session), logout: jest.fn(),
      requestAccountDeletionChallenge: jest.fn(), verifyAccountDeletionChallenge: jest.fn(), deleteAccount: jest.fn(),
      getAccountPreferences: jest.fn(async () => ({ contractVersion: "1" as const, requestId, preferences: { ageConfirmed, addressPreference: "妳" as const, updatedAt: now, revision: 1 } })),
      updateAccountPreferences: jest.fn(),
    },
    sessionStore: { load: jest.fn(async () => null), save: jest.fn(), clear: jest.fn() },
    getInstallationToken: async () => "test-installation", createRequestId: () => requestId, now: () => Date.parse(now),
  };
  const result = renderRouter({
    _layout: Root, "auth/_layout": AuthLayout, "auth/email": EmailAuthRoute, "(tabs)/_layout": TabsLayout,
    "memory/index": MemoryRoute,
    "(tabs)/index": Home, "(tabs)/ai": AiRoute, "(tabs)/journey": Home, "(tabs)/profile": Profile, "underage-exit": UnderageExitRoute,
    "journey/_layout": JourneyLayout, "journey/welcome": Home, "journey/body-knowledge": PrivatePage,
    "journey/adult-gate": AdultGateRoute, "journey/preface": PrivatePage, "journey/overnight": PrivatePage,
    "journey/behavior-map": PrivatePage, "journey/reflection": PrivatePage, "journey/final-preparation": PrivatePage,
    "journey/behavior-attitudes": PrivatePage, "journey/checklist": PrivatePage,
    "journey/communication-card": PrivatePage, "journey/preset-practice": PrivatePage,
  }, { initialUrl: "/(tabs)/profile" });
  return { result, loadAppearance };
}

async function login() {
  await act(async () => { router.push({ pathname: "/auth/email", params: { returnTo: "/(tabs)/profile" } }); });
  await submitEmail();
}

async function submitEmail() {
  fireEvent.changeText(await screen.findByLabelText("邮箱地址"), "person@example.com");
  fireEvent.press(screen.getByRole("button", { name: "发送验证码" }));
  fireEvent.changeText(await screen.findByLabelText("6 位验证码"), "123456");
  fireEvent.press(screen.getByRole("button", { name: "登录" }));
}

test.each([false, true])("login keeps the real navigator stable with account adulthood %s", async (ageConfirmed) => {
  let foreground: ((state: "active") => void) | undefined;
  const originalAdd = jest.mocked(AppState.addEventListener).getMockImplementation();
  const listener = jest.spyOn(AppState, "addEventListener").mockImplementation((event, callback) => {
    if (event === "change") foreground = callback;
    return { remove: jest.fn() };
  });
  try {
    const { result, loadAppearance } = setup(ageConfirmed);
    await screen.findByText("游客我的页面");
    await login();
    await screen.findByText("已登录的我的页面");
    await waitFor(() => expect(mockPreferences.getSnapshot().syncStatus).toBe("saved"));
    if (ageConfirmed) await waitFor(() => expect(mockRuntime.service.getSnapshot()?.ageConfirmed).toBe(true));
    await act(async () => { await Promise.resolve(); });
    expect(result.getPathname()).toBe("/profile");
    expect(screen.queryByText("正在打开内界 CAVE…")).toBeNull();
    expect(loadAppearance).toHaveBeenCalledTimes(ageConfirmed ? 1 : 0);
    expect(profileMounts).toBeLessThanOrEqual(2);
    const mountsAfterLogin = profileMounts;
    for (let count = 0; count < 3; count += 1) {
      await act(async () => { foreground!("active"); });
      await waitFor(() => expect(mockPreferences.getSnapshot().syncStatus).toBe("saved"));
      expect(result.getPathname()).toBe("/profile");
      expect(screen.getByText("已登录的我的页面")).toBeTruthy();
    }
    expect(profileMounts).toBe(mountsAfterLogin);
    expect(loadAppearance).toHaveBeenCalledTimes(ageConfirmed ? 1 : 0);
    expect(screen.queryByRole("tab")).toBeNull();
    await act(async () => { router.push("/(tabs)"); });
    await screen.findByText("首页");
    await act(async () => { router.back(); });
    expect(result.getPathname()).toBe("/profile");
  } finally { listener.mockImplementation(originalAdd ?? (() => ({ remove: jest.fn() }))); }
});

test("AI restores the originating profile after guest declaration and authentication", async () => {
  const { result } = setup();
  await screen.findByText("游客我的页面");
  await act(async () => { router.push("/(tabs)/ai"); });
  fireEvent.press(await screen.findByRole("button", { name: "我已年满 18 岁，继续" }));
  await submitEmail();
  expect(await screen.findByTestId("cave-ai-panel")).toBeTruthy();
  await waitFor(() => expect(result.getPathname()).toBe("/profile"));
  expect(screen.queryByText("聊一聊这份共同报告")).toBeNull();
  expect(screen.getByText("已登录的我的页面")).toBeTruthy();
});

test("the real memory page returns to a full-height conversation with the unsent draft intact", async () => {
  const { result } = setup();
  await screen.findByText("游客我的页面");
  await login();
  await waitFor(() => expect(mockPreferences.getSnapshot().syncStatus).toBe("saved"));
  await waitFor(() => expect(mockRuntime.service.getSnapshot()?.ageConfirmed).toBe(true));
  fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  const input = await screen.findByLabelText("发给内界 AI 的消息");
  fireEvent(input, "focus");
  fireEvent.changeText(input, "这句话还没有发出");
  fireEvent.press(screen.getByLabelText("记忆卡片"));
  await screen.findByText("完整对话");
  expect(result.getPathname()).toBe("/memory");
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  expect(await screen.findByLabelText("返回半屏")).toBeTruthy();
  expect(result.getPathname()).toBe("/profile");
  expect(screen.getByLabelText("发给内界 AI 的消息")).toHaveProp("value", "这句话还没有发出");
});

test("cancelling AI login returns to the original profile without opening the panel", async () => {
  const { result } = setup();
  await screen.findByText("游客我的页面");
  await act(async () => { router.push("/(tabs)/ai"); });
  fireEvent.press(await screen.findByRole("button", { name: "我已年满 18 岁，继续" }));
  await screen.findByLabelText("邮箱地址");
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  await screen.findByText("游客我的页面");
  expect(result.getPathname()).toBe("/profile");
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
});

test("AI waits for a remote revocation to settle before deciding access", async () => {
  const { result } = setup();
  await screen.findByText("游客我的页面");
  await login();
  await waitFor(() => expect(mockPreferences.getSnapshot().syncStatus).toBe("saved"));
  await waitFor(() => expect(mockRuntime.service.getSnapshot()?.ageConfirmed).toBe(true));
  let finish!: () => void;
  const response = new Promise<void>(resolve => { finish = resolve; });
  let sync!: Promise<void>;
  await act(async () => {
    sync = mockPreferences.sync({
      get: async () => {
        await response;
        return { ageConfirmed: false, addressPreference: "妳", updatedAt: now, revision: 2 };
      },
      update: jest.fn(),
    });
  });
  fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  await screen.findByText("正在确认访问权限…");
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
  await act(async () => { finish(); await sync; });
  await screen.findByRole("button", { name: "我已年满 18 岁，继续" });
  expect(result.getPathname()).toBe("/journey/adult-gate");
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
});

test("an underage decision blocks back navigation and subsequent AI links in the same session", async () => {
  const { result } = setup();
  await screen.findByText("游客我的页面");
  await act(async () => { router.push("/(tabs)/ai"); });
  fireEvent.press(await screen.findByRole("button", { name: "我未满 18 岁" }));
  await screen.findByTestId("underage-exit");
  await act(async () => { router.back(); });
  expect(result.getPathname()).toBe("/underage-exit");
  await act(async () => { router.push("/(tabs)/ai"); });
  await waitFor(() => expect(result.getPathname()).toBe("/underage-exit"));
  expect(screen.getByTestId("underage-exit")).toBeTruthy();
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
});

test("revocation locks a mounted private route and blocks reopening its deep link", async () => {
  const { result } = setup();
  await screen.findByText("游客我的页面");
  await login();
  await screen.findByText("已登录的我的页面");
  await waitFor(() => expect(mockRuntime.service.getSnapshot()?.ageConfirmed).toBe(true));
  await act(async () => { router.push("/journey/body-knowledge"); });
  await screen.findByText("受限旅程页面");
  await act(async () => { await mockPreferences.change({ ageConfirmed: false }); });
  await waitFor(() => expect(result.getPathname()).toBe("/journey/welcome"));
  expect(screen.queryByText("受限旅程页面")).toBeNull();
  await act(async () => { router.push("/journey/body-knowledge"); });
  await waitFor(() => expect(result.getPathname()).toBe("/journey/welcome"));
  expect(screen.queryByText("受限旅程页面")).toBeNull();
});
