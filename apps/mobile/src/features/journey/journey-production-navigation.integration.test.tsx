import { act, fireEvent, render, screen, waitFor, type RenderAPI } from "@testing-library/react-native";
import { StrictMode, type ReactElement } from "react";

import AdultGateRoute from "../../../app/journey/adult-gate";
import PrefaceRoute from "../../../app/journey/preface";
import WelcomeRoute from "../../../app/journey/welcome";
import { createJourneyDraft } from "./domain/types";
import {
  InMemoryCommunicationCardRepository,
  InMemoryJourneyDraftRepository,
} from "./infrastructure/in-memory-journey-repositories";
import { composeJourneyRuntime, type JourneyRuntime } from "./runtime/journey-runtime";
import {
  JourneyRuntimeProvider,
  useOptionalJourneyRuntime,
} from "./runtime/JourneyRuntimeProvider";

const mockRouter = { push: jest.fn(), replace: jest.fn() };
let mockRouterValue = mockRouter;
let mockEntry: string | undefined;
jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  useRouter: () => mockRouterValue,
  useLocalSearchParams: () => ({ entry: mockEntry }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));

// Drive the page callbacks without depending on the demo's internal card steps.
jest.mock("./ui/pages/preface-page", () => {
  const { Text } = jest.requireActual<typeof import("react-native")>("react-native");
  const { JourneyAction } = jest.requireActual<typeof import("./ui/components/JourneyAction")>("./ui/components/JourneyAction");
  return {
    PrefacePage: ({ actionLabel, legacyAddress, onConfirm, onSignIn }: { actionLabel: string; legacyAddress?: string; onConfirm(): Promise<void>; onSignIn?: () => void }) => (
      <>
        <Text>{legacyAddress ?? "默认称呼"}</Text>
        {onSignIn ? <Text>登录入口</Text> : null}
        <JourneyAction label={actionLabel} loadingLabel="正在保存" onAction={onConfirm} errorMessage="阅读状态暂时无法保存，请重试。" />
      </>
    ),
  };
});
let authorizedRuntimeRendered = false;
let runtimeReadyWhenPrefaceOpened: boolean | null = null;

function AdultGateReadinessProbe() {
  const journeyRuntime = useOptionalJourneyRuntime();
  if (journeyRuntime?.snapshot?.ageConfirmed === true) authorizedRuntimeRendered = true;
  return <AdultGateRoute />;
}

function runtime(adultDeclared = true) {
  let hasAdultDeclaration = adultDeclared;
  return composeJourneyRuntime({
    mode: "expo-go-demo",
    persistence: "memory-only",
    drafts: new InMemoryJourneyDraftRepository(),
    cards: new InMemoryCommunicationCardRepository(),
    clipboard: { setStringAsync: jest.fn(async () => undefined) },
    createId: () => "production-navigation-journey",
    now: () => "2026-08-28T12:00:00.000Z",
    adultDeclaration: {
      hasAdultDeclaration: async () => hasAdultDeclaration,
      recordAdultDeclaration: async () => { hasAdultDeclaration = true; },
      deleteAdultDeclaration: async () => { hasAdultDeclaration = false; },
      hasPendingLocalDataDeletion: async () => false,
    },
  });
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function openRoute(element: ReactElement, journeyRuntime: JourneyRuntime): Promise<RenderAPI> {
  const view = render(
    <JourneyRuntimeProvider createRuntime={async () => journeyRuntime}>{element}</JourneyRuntimeProvider>,
  );
  await act(async () => undefined);
  await waitFor(() => {
    expect(screen.queryByText("正在打开内界 CAVE…")).toBeNull();
    expect(screen.queryByText("正在恢复本机旅程…")).toBeNull();
  });
  expect(screen.queryByText("Expo Go 演示模式，数据仅在本次打开期间暂存")).toBeNull();
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEntry = undefined;
  mockRouterValue = mockRouter;
  authorizedRuntimeRendered = false;
  runtimeReadyWhenPrefaceOpened = null;
  mockRouter.replace.mockImplementation((path: string) => {
    if (path === "/journey/preface" && runtimeReadyWhenPrefaceOpened === null) {
      runtimeReadyWhenPrefaceOpened = authorizedRuntimeRendered;
    }
  });
});

test("legacy welcome opens the adult declaration with no extra start action", async () => {
  const journeyRuntime = runtime();
  const view = await openRoute(<WelcomeRoute />, journeyRuntime);

  expect(screen.getByTestId("adult-gate")).toBeTruthy();
  expect(screen.queryByText("开启旅程")).toBeNull();
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(journeyRuntime.service.getSnapshot()).toBeNull();
  view.unmount();
});

test("an undeclared legacy draft still starts at the adult declaration", async () => {
  const journeyRuntime = runtime();
  await journeyRuntime.drafts.saveActive({
    ...createJourneyDraft({ id: "undeclared", now: "2026-08-28T10:00:00.000Z" }),
    addressPreference: "你",
    prefaceRead: true,
    currentPage: "reflection",
  });
  const view = await openRoute(<WelcomeRoute />, journeyRuntime);

  expect(screen.getByTestId("adult-gate")).toBeTruthy();
  expect(screen.queryByText("开启旅程")).toBeNull();

  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(mockRouter.replace).not.toHaveBeenCalled();
  view.unmount();
});

test.each([
  { addressPreference: null, prefaceRead: false, label: "default address and unread preface" },
  { addressPreference: "妳" as const, prefaceRead: false, label: "unread preface" },
])("a confirmed draft with $label continues to the preface", async ({ addressPreference, prefaceRead }) => {
  const journeyRuntime = runtime();
  await journeyRuntime.drafts.saveActive({
    ...createJourneyDraft({ id: "onboarding", now: "2026-08-28T10:00:00.000Z" }),
    addressPreference,
    ageConfirmed: true,
    prefaceRead,
  });
  const view = await openRoute(<WelcomeRoute />, journeyRuntime);

  expect(screen.queryByText("继续旅程")).toBeNull();

  expect(mockRouter.replace).toHaveBeenCalledWith("/journey/preface");
  view.unmount();
});

test.each([null, "你", "妳"] as const)("a confirmed draft with completed onboarding opens the journey map for %s", async addressPreference => {
  const journeyRuntime = runtime();
  await journeyRuntime.drafts.saveActive({
    ...createJourneyDraft({ id: "resumable", now: "2026-08-28T10:00:00.000Z" }),
    addressPreference,
    ageConfirmed: true,
    prefaceRead: true,
  });
  const view = await openRoute(<WelcomeRoute />, journeyRuntime);

  expect(screen.queryByText("继续旅程")).toBeNull();

  expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)");
  view.unmount();
});

test("preface cannot be opened before the local adult declaration", async () => {
  const journeyRuntime = runtime();
  const view = await openRoute(<PrefaceRoute />, journeyRuntime);

  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/journey/adult-gate"));
  expect(screen.queryByText("欢迎来到内界 CAVE")).toBeNull();
  expect(journeyRuntime.service.getSnapshot()).toBeNull();
  view.unmount();
});

test("adult declaration creates the local journey and opens the preface", async () => {
  const journeyRuntime = runtime(false);
  const view = await openRoute(<AdultGateReadinessProbe />, journeyRuntime);

  expect(screen.getByTestId("adult-gate")).toBeTruthy();
  expect(screen.queryByText("开启旅程")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));

  await waitFor(() => expect(journeyRuntime.service.getSnapshot()).toMatchObject({
    ageConfirmed: true,
    prefaceRead: false,
    currentPage: "body-knowledge",
  }));
  expect(mockRouter.replace).toHaveBeenCalledWith("/journey/preface");
  expect(runtimeReadyWhenPrefaceOpened).toBe(true);
  view.unmount();
});

test("adult declaration publishes the confirmed snapshot before the preface renders", async () => {
  const journeyRuntime = runtime();
  const createRuntime = async () => journeyRuntime;
  const view = render(
    <JourneyRuntimeProvider createRuntime={createRuntime}>
      <AdultGateRoute />
    </JourneyRuntimeProvider>,
  );
  await act(async () => undefined);
  await screen.findByRole("button", { name: /^我已年满 18 岁/u });
  expect(screen.queryByText("Expo Go 演示模式，数据仅在本次打开期间暂存")).toBeNull();

  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/journey/preface"));
  mockRouter.replace.mockClear();

  view.rerender(
    <JourneyRuntimeProvider createRuntime={createRuntime}>
      <PrefaceRoute />
    </JourneyRuntimeProvider>,
  );

  expect(await screen.findByTestId("preface-scroll")).toBeTruthy();
  expect(mockRouter.replace).not.toHaveBeenCalledWith("/journey/adult-gate");
  view.unmount();
});

test("adult confirmation blocks the underage decision and only opens the preface when persistence finishes", async () => {
  const journeyRuntime = runtime(false);
  const savingDeclaration = deferred<void>();
  const saveActive = journeyRuntime.drafts.saveActive.bind(journeyRuntime.drafts);
  jest.spyOn(journeyRuntime.drafts, "saveActive").mockImplementation(async (draft) => {
    await savingDeclaration.promise;
    await saveActive(draft);
  });
  const view = await openRoute(<AdultGateRoute />, journeyRuntime);

  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));
  await waitFor(() => expect(journeyRuntime.drafts.saveActive).toHaveBeenCalledTimes(1));
  fireEvent.press(screen.getByRole("button", { name: "我未满 18 岁" }));

  expect(mockRouter.replace).not.toHaveBeenCalled();
  expect(journeyRuntime.service.getSnapshot()).toBeNull();

  await act(async () => savingDeclaration.resolve());
  await waitFor(() => expect(journeyRuntime.service.getSnapshot()).toMatchObject({ ageConfirmed: true }));
  expect(mockRouter.replace.mock.calls).toEqual([["/journey/preface"]]);
  view.unmount();
});

test("adult confirmation can retry after persistence fails", async () => {
  const journeyRuntime = runtime(false);
  const saveActive = journeyRuntime.drafts.saveActive.bind(journeyRuntime.drafts);
  jest.spyOn(journeyRuntime.drafts, "saveActive")
    .mockRejectedValueOnce(new Error("private persistence failure"))
    .mockImplementation(saveActive);
  const view = await openRoute(<AdultGateRoute />, journeyRuntime);

  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));

  expect(await screen.findByText("确认暂时无法保存，请重试。")).toBeTruthy();
  expect(screen.queryByText("private persistence failure")).toBeNull();
  expect(journeyRuntime.service.getSnapshot()).toBeNull();
  expect(mockRouter.replace).not.toHaveBeenCalled();

  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));
  await waitFor(() => expect(journeyRuntime.service.getSnapshot()).toMatchObject({ ageConfirmed: true }));
  expect(mockRouter.replace.mock.calls).toEqual([["/journey/preface"]]);
  view.unmount();
});

test("a failed adult declaration marker cannot navigate on the published service snapshot and can retry", async () => {
  const journeyRuntime = runtime(false);
  jest.spyOn(journeyRuntime.adultDeclaration, "recordAdultDeclaration")
    .mockRejectedValueOnce(new Error("adult declaration marker failure"))
    .mockResolvedValue(undefined);
  const view = await openRoute(<AdultGateRoute />, journeyRuntime);

  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));

  expect(await screen.findByText("确认暂时无法保存，请重试。")).toBeTruthy();
  expect(journeyRuntime.service.getSnapshot()).toMatchObject({ ageConfirmed: true });
  expect(mockRouter.replace).not.toHaveBeenCalledWith("/journey/preface");

  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));
  await waitFor(() => expect(mockRouter.replace.mock.calls).toEqual([["/journey/preface"]]));
  view.unmount();
});

test("a pending adult confirmation does not navigate after the route unmounts", async () => {
  const journeyRuntime = runtime(false);
  const savingDeclaration = deferred<void>();
  const saveActive = journeyRuntime.drafts.saveActive.bind(journeyRuntime.drafts);
  jest.spyOn(journeyRuntime.drafts, "saveActive").mockImplementation(async (draft) => {
    await savingDeclaration.promise;
    await saveActive(draft);
  });
  const view = await openRoute(<AdultGateRoute />, journeyRuntime);

  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));
  await waitFor(() => expect(journeyRuntime.drafts.saveActive).toHaveBeenCalledTimes(1));
  view.unmount();

  await act(async () => savingDeclaration.resolve());

  expect(journeyRuntime.service.getSnapshot()).toMatchObject({ ageConfirmed: true });
  expect(mockRouter.replace).not.toHaveBeenCalled();
});

test("underage action opens the blocking route without writing a declaration", async () => {
  const journeyRuntime = runtime(false);
  const view = await openRoute(<AdultGateRoute />, journeyRuntime);

  fireEvent.press(screen.getByRole("button", { name: "我未满 18 岁" }));

  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/underage-exit"));
  expect(journeyRuntime.service.getSnapshot()).toBeNull();
  view.unmount();
});

test("preface displays the default without saving it and waits for explicit confirmation", async () => {
  const journeyRuntime = runtime();
  await journeyRuntime.service.confirmAdult();
  const originalId = journeyRuntime.service.getSnapshot()?.id;
  const view = await openRoute(<PrefaceRoute />, journeyRuntime);

  expect(await screen.findByText("默认称呼")).toBeTruthy();
  expect(screen.queryAllByRole("radio")).toEqual([]);
  await waitFor(() => expect(journeyRuntime.service.getSnapshot()).toMatchObject({
    id: originalId,
    addressPreference: null,
    ageConfirmed: true,
    prefaceRead: false,
    currentPage: "body-knowledge",
  }));
  expect(screen.queryByText("登录入口")).toBeNull();
  expect(mockRouter.replace.mock.calls.filter(([path]) => path === "/(tabs)")).toHaveLength(0);

  fireEvent.press(screen.getByRole("button", { name: "我已了解" }));
  await waitFor(() => expect(journeyRuntime.service.getSnapshot()).toMatchObject({
    prefaceRead: true,
  }));
  await waitFor(() => {
    expect(mockRouter.replace.mock.calls.filter(([path]) => path === "/(tabs)")).toHaveLength(1);
  });
  view.unmount();
});

test("an unread persisted preface resumes with its saved address", async () => {
  const journeyRuntime = runtime();
  await journeyRuntime.service.confirmAdult();
  await journeyRuntime.service.dispatch({ type: "set-address-preference", preference: "你" });
  const view = await openRoute(<PrefaceRoute />, journeyRuntime);

  expect(screen.queryByText("登录入口")).toBeNull();
  expect(screen.queryAllByRole("radio")).toEqual([]);
  expect(screen.getByText("你")).toBeTruthy();
  expect(mockRouter.replace).not.toHaveBeenCalledWith("/(tabs)");
  view.unmount();
});

test("a completed preface deep-link navigates to the map exactly once", async () => {
  const journeyRuntime = runtime();
  await journeyRuntime.service.confirmAdult();
  await journeyRuntime.service.dispatch({ type: "set-address-preference", preference: "妳" });
  await journeyRuntime.service.dispatch({ type: "set-preface-read", read: true });
  const view = await openRoute(
    <StrictMode>
      <PrefaceRoute />
    </StrictMode>,
    journeyRuntime,
  );

  await waitFor(() => {
    expect(mockRouter.replace.mock.calls.filter(([path]) => path === "/(tabs)")).toHaveLength(1);
  });
  mockRouterValue = { ...mockRouter };
  view.rerender(
    <JourneyRuntimeProvider createRuntime={async () => journeyRuntime}>
      <StrictMode>
        <PrefaceRoute />
      </StrictMode>
    </JourneyRuntimeProvider>,
  );
  await waitFor(() => {
    expect(mockRouter.replace.mock.calls.filter(([path]) => path === "/(tabs)")).toHaveLength(1);
  });
  expect(screen.queryByRole("header", { name: "开始前，想告诉你" })).toBeNull();
  expect(screen.queryByRole("header", { name: "欢迎来到内界 CAVE" })).toBeNull();
  view.unmount();
});

test("a confirmed read preface without an explicit address resumes without changing the draft", async () => {
  const journeyRuntime = runtime();
  await journeyRuntime.service.confirmAdult();
  await journeyRuntime.service.dispatch({ type: "set-preface-read", read: true });
  const dispatch = jest.spyOn(journeyRuntime.service, "dispatch");
  const view = await openRoute(<PrefaceRoute />, journeyRuntime);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)"));
  expect(dispatch).not.toHaveBeenCalled();
  expect(journeyRuntime.service.getSnapshot()).toMatchObject({ addressPreference: null, prefaceRead: true });
  view.unmount();
});

test("a failed notice save never unlocks the map and allows retry without writing an address", async () => {
  const journeyRuntime = runtime();
  await journeyRuntime.service.confirmAdult();
  const service = journeyRuntime.service;
  const dispatch = jest.spyOn(service, "dispatch").mockRejectedValueOnce(new Error("private save failure"));
  const view = await openRoute(<PrefaceRoute />, journeyRuntime);
  const confirm = await screen.findByRole("button", { name: "我已了解" });
  fireEvent.press(confirm);
  expect(await screen.findByText("阅读状态暂时无法保存，请重试。")).toBeTruthy();
  expect(screen.queryByText("private save failure")).toBeNull();
  expect(service.getSnapshot()).toMatchObject({ addressPreference: null, ageConfirmed: true, prefaceRead: false });
  expect(mockRouter.replace).not.toHaveBeenCalledWith("/(tabs)");
  expect(confirm).toBeEnabled();
  fireEvent.press(confirm);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)"));
  expect(service.getSnapshot()).toMatchObject({ addressPreference: null, prefaceRead: true });
  expect(dispatch.mock.calls).toEqual([
    [{ type: "set-preface-read", read: true }],
    [{ type: "set-preface-read", read: true }],
  ]);
  view.unmount();
});

test("the declaration stays mounted and an impatient second press cannot navigate before the write", async () => {
  const journeyRuntime = runtime();
  await journeyRuntime.service.confirmAdult();
  const view = await openRoute(<PrefaceRoute />, journeyRuntime);
  const commit = deferred<void>();
  const save = journeyRuntime.drafts.saveActive.bind(journeyRuntime.drafts);
  const write = jest.spyOn(journeyRuntime.drafts, "saveActive").mockImplementation(async draft => {
    await commit.promise;
    await save(draft);
  });
  const confirm = screen.getByRole("button", { name: "我已了解" });
  fireEvent.press(confirm);
  fireEvent.press(confirm);
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId("preface-scroll")).toBeTruthy();
  expect(journeyRuntime.service.getSnapshot()?.prefaceRead).toBe(false);
  expect(mockRouter.replace).not.toHaveBeenCalled();
  await act(async () => commit.resolve());
  await waitFor(() => expect(mockRouter.replace.mock.calls).toEqual([["/(tabs)"]]));
  expect(journeyRuntime.service.getSnapshot()?.prefaceRead).toBe(true);
  view.unmount();
});

test.each([
  { Route: WelcomeRoute, entry: "map", destination: "/(tabs)" },
  { Route: AdultGateRoute, entry: "memory", destination: "/memory" },
  { Route: PrefaceRoute, entry: "first-overnight", destination: { pathname: "/rooms/choose", params: { scenario: "first-overnight" } } },
])("a finished journey without a draft preserves $entry and never creates another draft", async ({ Route, entry, destination }) => {
  const journeyRuntime = runtime();
  mockEntry = entry;
  await journeyRuntime.shellState.completeInitialJourney({
    initialJourneyId: "completed", initialJourneyCompletedAt: "2026-08-28T10:00:00.000Z",
  });
  const confirm = jest.spyOn(journeyRuntime.service, "confirmAdult");
  const view = await openRoute(<Route />, journeyRuntime);
  await waitFor(() => expect(mockRouter.replace.mock.calls).toEqual([[destination]]));
  expect(confirm).not.toHaveBeenCalled();
  expect(await journeyRuntime.drafts.loadActive()).toBeNull();
  expect(screen.queryByTestId("preface-scroll")).toBeNull();
  expect(screen.queryByTestId("adult-gate")).toBeNull();
  view.unmount();
});

test("an already confirmed declaration skips forward to the preface", async () => {
  const journeyRuntime = runtime();
  await journeyRuntime.service.confirmAdult();
  const view = await openRoute(<AdultGateRoute />, journeyRuntime);

  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/journey/preface"));
  expect(screen.queryByText("仅限已满 18 岁者")).toBeNull();
  view.unmount();
});

test("explicit scenario entry survives the preface and resumes the formal page", async () => {
  mockEntry = "first-overnight";
  const journeyRuntime = runtime();
  await journeyRuntime.service.confirmAdult();
  await journeyRuntime.service.dispatch({ type: "set-address-preference", preference: "妳" });
  await journeyRuntime.service.dispatch({ type: "set-preface-read", read: true });
  const view = await openRoute(<PrefaceRoute />, journeyRuntime);
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/journey/body-knowledge"));
  expect(mockRouter.replace).not.toHaveBeenCalledWith("/(tabs)");
  view.unmount();
});

test("explicit scenario entry survives adult declaration", async () => {
  mockEntry = "first-overnight";
  const journeyRuntime = runtime(false);
  const view = await openRoute(<AdultGateRoute />, journeyRuntime);
  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/journey/preface", params: { entry: "first-overnight" } }));
  view.unmount();
});

test.each([["memory", "/memory"], ["rooms", "/(tabs)/rooms"], ["ai", "/(tabs)/ai"]])("%s waits for the saved declaration before returning to the requested destination", async (entry, destination) => {
  mockEntry = entry;
  const journeyRuntime = runtime(false);
  const view = await openRoute(<AdultGateReadinessProbe />, journeyRuntime);
  fireEvent.press(screen.getByRole("button", { name: /^我已年满 18 岁/u }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/journey/preface", params: { entry } }));
  expect(journeyRuntime.service.getSnapshot()).toMatchObject({ ageConfirmed: true, prefaceRead: false });
  expect(mockRouter.replace).not.toHaveBeenCalledWith(destination);
  view.rerender(
    <JourneyRuntimeProvider createRuntime={async () => journeyRuntime}>
      <PrefaceRoute />
    </JourneyRuntimeProvider>,
  );
  fireEvent.press(await screen.findByRole("button", { name: "我已了解" }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith(destination));
  expect(journeyRuntime.service.getSnapshot()?.prefaceRead).toBe(true);
  view.unmount();
});
