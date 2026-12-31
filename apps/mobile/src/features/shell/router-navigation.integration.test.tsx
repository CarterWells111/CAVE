import { resolve } from "node:path";
import { Text } from "react-native";
import * as Linking from "expo-linking";
import { Stack, router } from "expo-router";
import { act, fireEvent, getMockContext, renderRouter, screen } from "expo-router/testing-library";

const mockShellLoad = jest.fn(async () => null);
const mockRuntime = { snapshot: { ageConfirmed: true, prefaceRead: true }, shellState: { load: mockShellLoad } };
const mockPrivateRead = jest.fn();
let mockAuthorized = false;
let mockSignedIn = false;
const mockLogout = jest.fn(async () => undefined);
const mockDeleteAccount = jest.fn();
const mockAuth = { status: "signedIn", accountId: "synthetic", logout: mockLogout, deleteAccount: mockDeleteAccount };
jest.mock("../auth/runtime/AuthProvider", () => ({
  useOptionalAuth: () => mockSignedIn ? mockAuth : null,
  useAuth: () => mockAuth,
}));
jest.mock("../../core/design/theme-provider", () => ({
  ...jest.requireActual("../../core/design/theme-provider"),
  useThemePreference: () => ({ preference: "system", resolvedTheme: "light", saving: false, setPreference: jest.fn() }),
}));
jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({
  useOptionalJourneyRuntime: () => mockAuthorized ? mockRuntime : null,
  useAdultDeclaration: () => ({ status: mockAuthorized ? "authorized" : "public" }),
}));
jest.mock("../account/runtime/AccountProfileProvider", () => ({
  useAccountProfile: () => ({ status: mockSignedIn ? "ready" : "signedOut" }),
}));
jest.mock("../journal/runtime/JournalAccessProvider", () => ({
  useJournalAccess: () => mockPrivateRead(),
  useReadyJournalService: () => mockPrivateRead(),
}));

const Root = () => <Stack screenOptions={{ headerShown: false }} />;
const Marker = () => <Text>旅程页面</Text>;
function open(initialUrl: string) {
  const actual = getMockContext(resolve(__dirname, "../../../app"));
  const overrides: Record<string, () => React.ReactElement> = {
    "./_layout.tsx": Root,
    "./journey/_layout.tsx": Root,
    "./journey/body-knowledge.tsx": Marker,
    "./journey/behavior-map.tsx": Marker,
    "./journey/final-preparation.tsx": Marker,
  };
  // Use real route paths, including the shell stack, loading each module only when visited.
  const context = Object.fromEntries(actual.keys().map((key) => [key.replace(/^\.\//u, "").replace(/\.[tj]sx?$/u, ""), overrides[key] ?? (() => {
    const Page = actual(key).default;
    return <Page />;
  })]));
  return renderRouter(context, { initialUrl });
}

beforeEach(() => {
  mockAuthorized = false;
  mockSignedIn = false;
  jest.clearAllMocks();
  mockPrivateRead.mockReset();
});

test.each(["/(tabs)", "/(tabs)/journey"])("repeated exits retain the original map at %s", async initialUrl => {
  mockAuthorized = true;
  const result = open(initialUrl);
  const map = await screen.findByTestId("journey-map");
  const path = result.getPathname();
  fireEvent(map, "layout", { nativeEvent: { layout: { width: 300, height: 1200, x: 0, y: 0 } } });
  for (const action of ["退出旅程", "返回地图"]) {
    fireEvent.press(screen.getByRole("button", { name: "打开旅程 02，理解我的性欲" }));
    await screen.findByText("1 / 3");
    expect(result.getPathname()).toBe("/explore/desire");
    if (action === "返回地图") {
      fireEvent.press(screen.getByRole("button", { name: "下一页" }));
      fireEvent.press(screen.getByRole("button", { name: "下一页" }));
    }
    fireEvent.press(await screen.findByRole("button", { name: action }));
    expect((await screen.findByTestId("journey-map")) === map).toBe(true);
    expect(screen.getByTestId("journey-map-scenario-branch")).toHaveStyle({ flexDirection: "column" });
    expect(result.getPathname()).toBe(path);
    expect(router.canGoBack()).toBe(false);
  }
});

test("nested practice and retired links return to the same map without stacking homes", async () => {
  mockAuthorized = true;
  open("/(tabs)");
  const map = await screen.findByTestId("journey-map");
  await act(async () => { router.push("/(tabs)/practice"); });
  fireEvent.press(await screen.findByRole("button", { name: "返回" }));
  expect((await screen.findByTestId("journey-map")) === map).toBe(true);
  expect(router.canGoBack()).toBe(false);

  for (const href of ["/journal", "/(tabs)/journal", "/(tabs)/journey"] as const) {
    await act(async () => { router.push(href); });
    expect((await screen.findByTestId("journey-map")) === map).toBe(true);
    expect(router.canGoBack()).toBe(false);
  }
  expect(mockPrivateRead).not.toHaveBeenCalled();
});

test("exiting a sample keeps the profile history that preceded the first map", async () => {
  mockAuthorized = true;
  const result = open("/profile");
  await act(async () => { router.push("/(tabs)/journal"); });
  const map = await screen.findByTestId("journey-map");
  fireEvent.press(screen.getByRole("button", { name: "打开旅程 03，认识愉悦的方式" }));
  fireEvent.press(await screen.findByRole("button", { name: "退出旅程" }));
  expect((await screen.findByTestId("journey-map")) === map).toBe(true);
  expect(router.canGoBack()).toBe(true);
  await act(async () => { router.back(); });
  expect(result.getPathname()).toBe("/profile");
  expect(router.canGoBack()).toBe(false);
});

test("the guest can reach profile from the avatar and return without any tabs", async () => {
  mockAuthorized = true;
  const result = open("/(tabs)");
  fireEvent.press(await screen.findByRole("button", { name: "我的" }));
  expect(result.getPathname()).toBe("/profile");
  expect(screen.queryByRole("tab")).toBeNull();
  expect(screen.getByRole("button", { name: "记忆卡片" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "双人空间" })).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  await screen.findByText("旅程 01");
  expect(result.getPathname()).toBe("/");
  expect(screen.queryByRole("tab")).toBeNull();
  expect(mockShellLoad).not.toHaveBeenCalled();
});

test.each(["/profile", "/settings", "/settings/account-privacy"])("cold link %s has a safe return to the journey", async (path) => {
  const result = open(path);
  fireEvent.press(await screen.findByRole("button", { name: "返回" }));
  await screen.findByTestId("adult-gate");
  expect(result.getPathname()).toBe("/");
});

test("privacy and settings return to their actual callers when there is history", async () => {
  const result = open("/profile");
  fireEvent.press(await screen.findByRole("button", { name: "设置" }));
  fireEvent.press(await screen.findByRole("button", { name: /账号与隐私/u }));
  expect(result.getPathname()).toBe("/settings/account-privacy");
  fireEvent.press(await screen.findByRole("button", { name: "返回" }));
  expect(result.getPathname()).toBe("/settings");
  fireEvent.press(await screen.findByRole("button", { name: "返回" }));
  expect(result.getPathname()).toBe("/profile");
});

test("the profile path separates cancellable logout from verified cloud deletion", async () => {
  mockSignedIn = true;
  mockPrivateRead.mockReturnValue({ ensureDeletionCleanup: jest.fn(async () => false) });
  const result = open("/profile");
  fireEvent.press(await screen.findByRole("button", { name: "设置" }));
  expect(result.getPathname()).toBe("/settings");
  expect(screen.queryByRole("button", { name: "删除账号" })).toBeNull();
  fireEvent.press(await screen.findByRole("button", { name: "退出登录" }));
  fireEvent.press(screen.getByRole("button", { name: "取消退出" }));
  fireEvent.press(screen.getByRole("button", { name: /账号与隐私/u }));
  expect(result.getPathname()).toBe("/settings/account-privacy");
  expect(screen.queryByRole("button", { name: "退出登录" })).toBeNull();
  fireEvent.press(await screen.findByRole("button", { name: "删除账号" }));
  expect(result.getPathname()).toBe("/auth/delete-account");
  expect(await screen.findByRole("header", { name: "删除云端账户" })).toBeTruthy();
  expect(mockDeleteAccount).not.toHaveBeenCalled();
  expect(mockLogout).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  expect(result.getPathname()).toBe("/settings/account-privacy");
});

test.each([
  ["/journey/behavior-attitudes", "/journey/behavior-map"],
  ["/journey/checklist", "/journey/final-preparation"],
  ["/journey/communication-card", "/journey/final-preparation"],
])("resolves compatibility deep link %s", async (initialUrl, expected) => {
  const result = open(initialUrl);
  await screen.findByText("旅程页面");
  expect(result.getPathname()).toBe(expected);
});

test.each([
  "/assistant?journeyId=first-overnight", "/assistant-history", "/journal", "/journal/private-record",
  "/journal/new", "/journal/review", "/journal/missing/edit", "/journal/missing/add",
  "/journal/missing/entry/missing-entry", "/cards/card", "/growth", "/reviews", "/reviews/report", "/reviews/topic/body",
  "/practice/session",
])("cold link %s returns to journey without reading a private record", async (initialUrl) => {
  const result = open(initialUrl);
  await screen.findByTestId("adult-gate");
  expect(result.getPathname()).toBe("/");
  expect(result.getSearchParams()).toEqual({});
  expect(mockPrivateRead).not.toHaveBeenCalled();
});

test("the legacy practice link preserves the target behind the declaration", async () => {
  const result = open("/journey/preset-practice");
  await screen.findByTestId("adult-gate");
  expect(result.getPathname()).toBe("/practice");
  expect(screen.queryByText("说出暂停")).toBeNull();
  expect(mockPrivateRead).not.toHaveBeenCalled();
});

test.each(["/journal/record-a", "/journal/review", "/journal/new"])("even authorized users cannot open %s or send a handoff", async initialUrl => {
  mockAuthorized = true;
  const result = open(initialUrl);
  await screen.findByText("旅程 01");
  expect(result.getPathname()).toBe("/");
  expect(mockPrivateRead).not.toHaveBeenCalled();
  expect(screen.queryByText(/AI陪我|手记/u)).toBeNull();
});

test("warm links return home without losing the retained journey destinations", async () => {
  const result = open("/profile");
  await act(async () => { router.push("/(tabs)/journal"); });
  expect(result.getPathname()).toBe("/");
  expect(mockPrivateRead).not.toHaveBeenCalled();
  await act(async () => { router.push("/journey/checklist"); });
  expect(result.getPathname()).toBe("/journey/final-preparation");
});

test("an incoming URL event cannot reopen journal on a running app", async () => {
  let receive: ((event: { url: string }) => void) | undefined;
  const originalAdd = Linking.addEventListener;
  const subscription = jest.spyOn(Linking, "addEventListener").mockImplementation((_type, listener) => {
    receive = listener;
    return originalAdd(_type, listener);
  });
  try {
    const result = open("/profile");
    expect(receive).toBeDefined();
    await act(async () => { receive!({ url: "cave:///journal" }); });
    expect(result.getPathname()).toBe("/");
    expect(mockPrivateRead).not.toHaveBeenCalled();
  } finally { subscription.mockRestore(); }
});
