import { act, fireEvent, render, screen, waitFor, within, type RenderAPI } from "@testing-library/react-native";
import type { ReactElement } from "react";

import BehaviorMapRoute from "../../../app/journey/behavior-map";
import BodyKnowledgeRoute from "../../../app/journey/body-knowledge";
import FinalPreparationRoute from "../../../app/journey/final-preparation";
import OvernightRoute from "../../../app/journey/overnight";
import PresetPracticeRoute from "../../../app/journey/preset-practice";
import ReflectionRoute from "../../../app/journey/reflection";
import WelcomeRoute from "../../../app/journey/welcome";
import type { JourneyPageId } from "./domain/types";
import { InMemoryCommunicationCardRepository, InMemoryJourneyDraftRepository } from "./infrastructure/in-memory-journey-repositories";
import { composeJourneyRuntime, type JourneyRuntime } from "./runtime/journey-runtime";
import { JourneyRuntimeProvider } from "./runtime/JourneyRuntimeProvider";

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn()
};

jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  Redirect: ({ href }: { href: string }) => {
    mockRouter.replace(href);
    return null;
  },
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
  useLocalSearchParams: () => ({}),
  useRouter: () => mockRouter
}));

beforeEach(() => {
  jest.clearAllMocks();
});

function runtime(clipboard = { setStringAsync: jest.fn(async () => undefined) }) {
  const drafts = new InMemoryJourneyDraftRepository();
  const cards = new InMemoryCommunicationCardRepository();
  return composeJourneyRuntime({
    mode: "expo-go-demo",
    persistence: "memory-only",
    drafts,
    cards,
    clipboard,
    createId: () => "production-flow-journey",
    now: () => "2026-08-27T12:00:00.000Z"
  });
}

async function unlockFivePageJourney(journeyRuntime: JourneyRuntime) {
  await journeyRuntime.service.confirmAdult();
  await journeyRuntime.service.dispatch({ type: "set-address-preference", preference: "你" });
  await journeyRuntime.service.dispatch({ type: "set-preface-read", read: true });
  for (const cardId of [
    "draft-knowledge-body-signals",
    "draft-knowledge-consent",
    "draft-knowledge-health"
  ]) {
    await journeyRuntime.controller.readKnowledge(cardId);
  }
  await journeyRuntime.controller.saveOvernight({
    expectationIds: [],
    concernIds: [],
    customNote: ""
  });
  for (const behaviorId of [
    "behavior-hug",
    "draft-kissing",
    "behavior-same-bed",
    "behavior-my-nudity",
    "behavior-partner-nudity",
    "behavior-over-clothes-touch",
    "behavior-direct-touch"
  ]) {
    await journeyRuntime.controller.setBehaviorAttitude(behaviorId, "skip");
  }
  await journeyRuntime.controller.setExplicitContentConsent(false);
  await journeyRuntime.service.dispatch({
    type: "record-point-event",
    key: "progress:consent-reminder-seen:v1",
  });
}

async function openRoute(element: ReactElement, journeyRuntime: JourneyRuntime): Promise<RenderAPI> {
  const view = render(
    <JourneyRuntimeProvider createRuntime={async () => journeyRuntime}>
      {element}
    </JourneyRuntimeProvider>
  );
  await act(async () => undefined);
  await waitFor(() => {
    expect(screen.queryByText("正在打开内界 CAVE…")).toBeNull();
    expect(screen.queryByText("正在恢复本机旅程…")).toBeNull();
  });
  expect(screen.queryByText("Expo Go 演示模式，数据仅在本次打开期间暂存")).toBeNull();
  return view;
}

test("the production routes expose all five content pages offline", async () => {
  const originalFetch = globalThis.fetch;
  const offlineFetch = jest.fn(async () => { throw new Error("offline"); });
  globalThis.fetch = offlineFetch as typeof fetch;
  const journeyRuntime = runtime();
  let view: RenderAPI | undefined;

  try {
    view = await openRoute(<WelcomeRoute />, journeyRuntime);
    expect(screen.queryByTestId("progress-center")).toBeNull();
    view.unmount();

    await unlockFivePageJourney(journeyRuntime);
    const screens: Array<[JourneyPageId, number, ReactElement]> = [
      ["body-knowledge", 1, <BodyKnowledgeRoute />],
      ["overnight", 2, <OvernightRoute />],
      ["behavior-map", 3, <BehaviorMapRoute />],
      ["reflection", 4, <ReflectionRoute />],
      ["final-preparation", 5, <FinalPreparationRoute />]
    ];

    for (const [pageId, pageNumber, route] of screens) {
      await journeyRuntime.service.navigateTo(pageId);
      view = await openRoute(route, journeyRuntime);
      expect(screen.getByTestId(`journey-page-${pageId}`)).toBeTruthy();
      expect(within(screen.getByTestId("progress-center")).getByText(`${pageNumber} / 5`)).toBeTruthy();
      expect(screen.queryByText(/8\s*\/\s*8|共\s*8\s*页/u)).toBeNull();
      expect(screen.getByRole("button", { name: "旅程选项" })).toBeTruthy();
      view.unmount();
      view = undefined;
    }

    expect(offlineFetch).not.toHaveBeenCalled();
  } finally {
    view?.unmount();
    globalThis.fetch = originalFetch;
  }
}, 15_000);

test("the production landing opens onboarding without creating an active draft", async () => {
  const journeyRuntime = runtime();
  const view = await openRoute(<WelcomeRoute />, journeyRuntime);

  expect(await screen.findByTestId("adult-gate")).toBeTruthy();
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(screen.queryByText("开启旅程")).toBeNull();
  expect(await journeyRuntime.drafts.loadActive()).toBeNull();
  view.unmount();
});

test("the production reminder states revocable consent without questions and advances to the draft", async () => {
  const journeyRuntime = runtime();
  await unlockFivePageJourney(journeyRuntime);
  await journeyRuntime.service.navigateTo("reflection");
  const view = await openRoute(<ReflectionRoute />, journeyRuntime);

  expect(screen.getByText("这是你此刻的感受，不是你必须履行的承诺。")).toBeTruthy();
  expect(screen.getByText("即使之前同意过，你仍然可以随时改变主意、撤回同意。")).toBeTruthy();
  expect(screen.getByText("你不需要解释，也不需要把话说得完美。")).toBeTruthy();
  expect(screen.queryAllByRole("radio")).toEqual([]);
  expect(screen.queryAllByRole("checkbox")).toEqual([]);

  fireEvent.press(screen.getByRole("button", { name: "我知道了，继续整理沟通草稿" }));

  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/journey/final-preparation"));
  expect(journeyRuntime.service.getSnapshot()?.pointEventKeys)
    .toContain("progress:consent-reminder-seen:v1");
  view.unmount();
});

test("the production final screen saves retained sections before offering optional practice", async () => {
  const journeyRuntime = runtime();
  const completeInitialJourney = jest.spyOn(journeyRuntime.controller, "completeInitialJourney");
  await unlockFivePageJourney(journeyRuntime);
  await journeyRuntime.service.navigateTo("final-preparation");
  const view = await openRoute(<FinalPreparationRoute />, journeyRuntime);

  expect(screen.queryByText("保留在沟通草稿中")).toBeNull();
  expect(screen.queryByText("只给自己看的准备")).toBeNull();
  expect(screen.queryByText("逐段确认沟通内容")).toBeNull();
  expect(screen.queryByRole("button", { name: "复制已确认内容" })).toBeNull();
  expect(screen.queryByRole("button", { name: "保存为图片" })).toBeNull();
  fireEvent.press(screen.getAllByText("从草稿中删除")[0]!);
  await screen.findByText("已从草稿中删除");
  await waitFor(() => expect(
    screen.getByRole("button", { name: "保存并查看我的沟通草稿" }),
  ).toHaveProp("accessibilityState", expect.objectContaining({ disabled: false })));
  fireEvent.press(screen.getByRole("button", { name: "保存并查看我的沟通草稿" }));
  expect(await screen.findByRole("header", { name: "沟通草稿已保存" })).toBeTruthy();
  expect(completeInitialJourney).not.toHaveBeenCalled();
  expect(mockRouter.replace).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "排练一下这句话" }));
  await waitFor(() => expect(completeInitialJourney).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(mockRouter.replace)
    .toHaveBeenCalledWith(expect.objectContaining({ pathname: "/practice" })));
  const saved = await journeyRuntime.cards.load("card:production-flow-journey");
  expect(saved).toMatchObject({
    journeyId: "production-flow-journey"
  });
  expect(saved?.card["communication-night-expectations"].visibility).toBe("deleted");
  expect(Object.entries(saved?.card ?? {}).filter(([id]) => id !== "communication-night-expectations").every(([, { needsReview, visibility }]) => (
    needsReview === false && visibility === "pending"
  ))).toBe(true);
  view.unmount();
});

test("the production final screen can finish without entering practice", async () => {
  const journeyRuntime = runtime();
  const completeInitialJourney = jest.spyOn(journeyRuntime.controller, "completeInitialJourney");
  await unlockFivePageJourney(journeyRuntime);
  await journeyRuntime.service.navigateTo("final-preparation");
  const view = await openRoute(<FinalPreparationRoute />, journeyRuntime);

  fireEvent.press(screen.getByRole("button", { name: "保存并查看我的沟通草稿" }));
  expect(await screen.findByRole("header", { name: "沟通草稿已保存" })).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "暂时不用，完成旅程" }));

  await waitFor(() => expect(completeInitialJourney).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)"));
  view.unmount();
});

test("the removed journey practice route redirects to the main practice tab", () => {
  render(<PresetPracticeRoute />);

  expect(mockRouter.replace).toHaveBeenCalledWith("/practice");
});
