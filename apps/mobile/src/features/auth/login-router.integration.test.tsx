import type { AuthSessionResponse, UpdateAccountPreferencesRequest } from "@cave/contracts";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { router } from "expo-router";
import { useEffect } from "react";
import { AppState, Text } from "react-native";

import RootLayout from "../../../app/_layout";
import IndexRoute from "../../../app/index";
import UnderageExitRoute from "../../../app/underage-exit";
import AuthLayout from "../../../app/auth/_layout";
import EmailAuthRoute from "../../../app/auth/email";
import TabsLayout from "../../../app/(tabs)/_layout";
import Home from "../../../app/(tabs)/index";
import ProfileRoute from "../../../app/(tabs)/profile";
import AiRoute from "../../../app/(tabs)/ai";
import WelcomeRoute from "../../../app/journey/welcome";
import AdultGateRoute from "../../../app/journey/adult-gate";
import FinalPreparationRoute from "../../../app/journey/final-preparation";
import PrefaceRoute from "../../../app/journey/preface";
import JoinRoute from "../../../app/join";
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
function PrivatePage() {
  useJourneyRuntime();
  return <Text>受限旅程页面</Text>;
}

function setup(ageConfirmed = true, initialUrl = "/(tabs)/profile", profile = Profile) {
  jest.clearAllMocks();
  profileMounts = 0;
  let encoded: string | null = null;
  let declared = false;
  const writePreferences = jest.fn(async (value: string) => { encoded = value; });
  mockPreferences = new AccountPreferencesService({ get: async () => encoded, set: writePreferences });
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
      updateAccountPreferences: jest.fn(async (_token: string, input: UpdateAccountPreferencesRequest) => {
        ageConfirmed = input.changes.ageConfirmed ?? ageConfirmed;
        return { contractVersion: "1" as const, requestId,
          preferences: { ageConfirmed, addressPreference: "妳" as const, updatedAt: now, revision: input.expectedRevision + 1 } };
      }),
    },
    sessionStore: { load: jest.fn(async () => null), save: jest.fn(), clear: jest.fn() },
    getInstallationToken: async () => "test-installation", createRequestId: () => requestId, now: () => Date.parse(now),
  };
  const result = renderRouter({
    _layout: Root, index: IndexRoute, "auth/_layout": AuthLayout, "auth/email": EmailAuthRoute, "(tabs)/_layout": TabsLayout,
    "memory/index": MemoryRoute, join: JoinRoute, "(tabs)/practice": PrivatePage, "(tabs)/rooms": PrivatePage,
    "(tabs)/index": Home, "(tabs)/ai": AiRoute, "(tabs)/journey": Home, "(tabs)/profile": profile, "underage-exit": UnderageExitRoute,
    "journey/_layout": JourneyLayout, "journey/welcome": WelcomeRoute, "journey/body-knowledge": PrivatePage,
    "journey/adult-gate": AdultGateRoute, "journey/preface": PrefaceRoute, "journey/overnight": PrivatePage,
    "journey/behavior-map": PrivatePage, "journey/reflection": PrivatePage, "journey/final-preparation": FinalPreparationRoute,
    "journey/behavior-attitudes": PrivatePage, "journey/checklist": PrivatePage,
    "journey/communication-card": PrivatePage, "journey/preset-practice": PrivatePage,
  }, { initialUrl });
  return { result, loadAppearance, writePreferences };
}

async function login() {
  await act(async () => { router.push({ pathname: "/auth/email", params: { returnTo: "/(tabs)/profile" } }); });
  await submitEmail();
}

async function submitEmail() {
  fireEvent.changeText(await screen.findByLabelText("邮箱地址"), "person@example.com");
  fireEvent.press(screen.getByRole("button", { name: /^(获取|发送)验证码$/u }));
  fireEvent.changeText(await screen.findByLabelText("6 位验证码"), "123456");
  fireEvent.press(screen.getByRole("button", { name: "登录" }));
}

async function acceptNotice() {
  await screen.findByTestId("journey-preface");
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
  const skip = screen.queryByRole("button", { name: "跳到声明" });
  if (skip) fireEvent.press(skip);
  fireEvent.press(await screen.findByRole("button", { name: "我已了解" }));
  await waitFor(() => expect(mockRuntime.service.getSnapshot()?.prefaceRead).toBe(true));
}

async function completeGuestOnboarding() {
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
  fireEvent.press(await screen.findByRole("button", { name: /^我已年满 18 岁/u }));
  await acceptNotice();
}

async function readNoticeAfterLogin() {
  await act(async () => { router.push("/journey/preface"); });
  await acceptNotice();
  await screen.findByTestId("journey-map-scroll");
  await act(async () => { router.back(); });
  await screen.findByText("已登录的我的页面");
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
    await screen.findByTestId(ageConfirmed ? "journey-preface" : "adult-gate");
    expect(screen.queryByTestId("cave-launcher")).toBeNull();
    await act(async () => { router.back(); });
    expect(result.getPathname()).toBe("/profile");
  } finally { listener.mockImplementation(originalAdd ?? (() => ({ remove: jest.fn() }))); }
});

test.each(["profile", "invitation"])("a failed account activation can retry without losing the %s route", async target => {
  const invite = "opaque_token-1234567890";
  const invitation = target === "invitation";
  const { result, writePreferences } = setup(invitation);
  await screen.findByText("游客我的页面");
  // Fail only the account activation write, after the guest store is initialized.
  writePreferences.mockRejectedValueOnce(new Error("local write failed"));
  const returnTo = invitation ? `/join?invite=${invite}` : "/(tabs)/profile";
  await act(async () => { router.push({ pathname: "/auth/email", params: { returnTo } }); });
  await submitEmail();
  if (!invitation) {
    await screen.findByText("已登录的我的页面");
    await act(async () => { router.push("/(tabs)"); });
  }
  const retry = await screen.findByRole("button", { name: "重试" });
  expect(mockPreferences.getSnapshot()).toMatchObject({ owner: accountId, ready: false });
  expect(mockDependencies.api.getAccountPreferences).not.toHaveBeenCalled();
  expect(screen.queryByTestId("adult-gate")).toBeNull();
  expect(screen.queryByTestId("journey-map-scroll")).toBeNull();
  expect(screen.queryByLabelText("邀请令牌")).toBeNull();
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
  expect(globalThis.fetch).not.toHaveBeenCalled();
  fireEvent.press(retry);
  await waitFor(() => expect(mockPreferences.getSnapshot().syncStatus).toBe("saved"));
  if (!invitation) fireEvent.press(await screen.findByRole("button", { name: /^我已年满 18 岁/u }));
  await screen.findByTestId("journey-preface");
  expect(screen.queryByLabelText("邀请令牌")).toBeNull();
  expect(screen.queryByTestId("journey-map-scroll")).toBeNull();
  await acceptNotice();
  if (invitation) expect(await screen.findByLabelText("邀请令牌")).toHaveProp("value", invite);
  else await screen.findByTestId("journey-map-scroll");
  expect(result.getPathname()).toBe(invitation ? "/join" : "/");
  expect(mockDependencies.api.loginEmailChallenge).toHaveBeenCalledTimes(1);
});

test("cold startup reaches the age decision, then the notice and map without a welcome detour", async () => {
  const error = jest.spyOn(console, "error");
  const { result } = setup(true, "/");
  await screen.findByTestId("adult-gate");
  expect(screen.queryByRole("button", { name: "开启旅程" })).toBeNull();
  expect(screen.queryByTestId("journey-map-scroll")).toBeNull();
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
  await completeGuestOnboarding();
  await screen.findByTestId("journey-map-scroll");
  expect(screen.getByTestId("cave-launcher")).toBeTruthy();
  expect(result.getPathname()).toBe("/");
  expect(router.canGoBack()).toBe(false);
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(error.mock.calls.flat().join(" ")).not.toMatch(/before mounting|not mounted|not handled|Maximum update depth/iu);
});

test("one back press from the real profile after email login returns to the journey map", async () => {
  const { result } = setup(true, "/", ProfileRoute);
  await completeGuestOnboarding();
  await screen.findByTestId("journey-map-scroll");
  fireEvent.press(screen.getByRole("button", { name: "我的" }));
  fireEvent.press(await screen.findByRole("button", { name: "邮箱登录" }));
  await submitEmail();
  await waitFor(() => expect(result.getPathname()).toBe("/profile"));
  await waitFor(() => expect(mockPreferences.getSnapshot().syncStatus).toBe("saved"));
  expect(mockDependencies.api.loginEmailChallenge).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  await waitFor(() => expect(result.getPathname()).toBe("/"));
  expect(screen.getByTestId("journey-map-scroll")).toBeTruthy();
  expect(router.canGoBack()).toBe(false);
});

test("an inactive final step cannot steal the active invitation after onboarding", async () => {
  const { result } = setup(true, "/journey/final-preparation");
  await screen.findByTestId("adult-gate");
  await act(async () => { router.push("/join?invite=opaque_token-1234567890"); });
  await waitFor(() => expect(result.getPathname()).toBe("/join"));
  await completeGuestOnboarding();
  await screen.findByRole("button", { name: "登录后继续" });
  expect(result.getPathname()).toBe("/join");
  expect(screen.queryByTestId("journey-map-scroll")).toBeNull();
});

test("a legacy welcome link opens the original memory destination only after acknowledgement", async () => {
  const { result } = setup(true, "/journey/welcome?entry=memory");
  await screen.findByTestId("adult-gate");
  expect(screen.queryByRole("button", { name: "开启旅程" })).toBeNull();
  await completeGuestOnboarding();
  await screen.findByText("登录后可以查看自己的记忆卡片和本机对话。");
  expect(result.getPathname()).toBe("/memory");
});

test("AI restores the originating profile after guest declaration and authentication", async () => {
  const { result } = setup();
  await screen.findByText("游客我的页面");
  await act(async () => { router.push("/(tabs)/ai"); });
  await completeGuestOnboarding();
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
  await readNoticeAfterLogin();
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
  await completeGuestOnboarding();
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
  await readNoticeAfterLogin();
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
  await screen.findByTestId("adult-gate");
  expect(result.getPathname()).toBe("/ai");
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
});

test("an underage decision blocks back navigation and subsequent AI links in the same session", async () => {
  const { result } = setup();
  await screen.findByText("游客我的页面");
  // Use a separate root screen so replacing it leaves an actual back target.
  await act(async () => { router.push("/memory"); });
  fireEvent.press(await screen.findByRole("button", { name: "我未满 18 岁" }));
  await screen.findByTestId("underage-exit");
  expect(router.canGoBack()).toBe(true);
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
  await acceptNotice();
  await screen.findByText("受限旅程页面");
  await act(async () => { await mockPreferences.change({ ageConfirmed: false }); });
  await screen.findByTestId("adult-gate");
  expect(result.getPathname()).toBe("/journey/body-knowledge");
  expect(screen.queryByText("受限旅程页面")).toBeNull();
  await act(async () => { router.push("/journey/body-knowledge"); });
  await screen.findByTestId("adult-gate");
  expect(screen.queryByText("受限旅程页面")).toBeNull();
});

test.each(["/practice", "/rooms", "/journey/body-knowledge"])("cold link %s preserves its screen behind both gates", async path => {
  const { result } = setup(true, path);
  await screen.findByTestId("adult-gate");
  expect(screen.queryByText("受限旅程页面")).toBeNull();
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));
  await screen.findByTestId("journey-preface");
  expect(screen.queryByText("受限旅程页面")).toBeNull();
  expect(globalThis.fetch).not.toHaveBeenCalled();
  await acceptNotice();
  await screen.findByText("受限旅程页面");
  expect(result.getPathname()).toBe(path);
});

test("an invitation survives declaration and login without auto-joining or showing private content", async () => {
  const invite = "opaque_token-1234567890";
  const { result } = setup(true, "/join?invite=" + invite);
  await screen.findByTestId("adult-gate");
  expect(screen.queryByLabelText("邀请令牌")).toBeNull();
  await completeGuestOnboarding();
  fireEvent.press(await screen.findByRole("button", { name: "登录后继续" }));
  await submitEmail();
  expect(await screen.findByLabelText("邀请令牌")).toHaveProp("value", invite);
  expect(result.getPathname()).toBe("/join");
  expect(screen.getByRole("button", { name: "同意云端保存，加入房间" })).toBeTruthy();
});
