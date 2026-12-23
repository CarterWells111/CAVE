import { act, renderHook } from "@testing-library/react-native";
import { useOverlayNavigation } from "./use-overlay-navigation";

const mockRouter = { push: jest.fn() };
let mockPath: string;
jest.mock("expo-router", () => ({
  usePathname: () => mockPath,
  useRouter: () => mockRouter,
}));

function setup(initial: string | null = "first") {
  const open = jest.fn();
  const discuss = jest.fn();
  const hook = renderHook((owner: string | null) => useOverlayNavigation(owner, open, discuss), { initialProps: initial });
  return { ...hook, open, discuss };
}
beforeEach(() => {
  mockRouter.push.mockClear();
  mockPath = "/";
});

test("guests enter the AI gate with no draft or report in the route", () => {
  const { result, discuss } = setup(null);
  act(() => result.current.actions.openAI());
  expect(mockRouter.push).toHaveBeenCalledWith("/(tabs)/ai");
  expect(result.current.navigation.panel).toBe("closed");
  expect(discuss).not.toHaveBeenCalled();
});

test("an expanded conversation resumes only after leaving and returning to the origin", () => {
  const { result, rerender, open } = setup();
  act(() => result.current.actions.openAI());
  act(() => result.current.navigation.onPanelChange("full"));
  act(() => result.current.actions.openMemory("card-id"));
  expect(result.current.navigation.panel).toBe("closed");
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/memory", params: { id: "card-id" } });
  mockPath = "/memory";
  rerender("first");
  expect(result.current.navigation.panel).toBe("closed");
  mockPath = "/";
  rerender("first");
  expect(result.current.navigation.panel).toBe("full");
  expect(open).toHaveBeenCalledTimes(1);
  rerender("second");
  expect(result.current.navigation.panel).toBe("closed");
});

test("waiting for age or profile confirmation disables discussion until both decisions settle", () => {
  const discuss = jest.fn();
  const report = { status: "ready" as const, sections: { commonAndDifferences: "共同点", adviceForBoth: "建议", nextSteps: "下一步" } };
  const { result, rerender } = renderHook(({ checking, loading }: { checking: boolean; loading: boolean }) =>
    useOverlayNavigation("first", jest.fn(), discuss, checking, loading), {
    initialProps: { checking: true, loading: false },
  });
  expect(result.current.actions.canDiscuss).toBe(false);
  act(() => result.current.actions.discussReport(report));
  rerender({ checking: false, loading: true });
  expect(result.current.actions.canDiscuss).toBe(false);
  act(() => result.current.actions.discussReport(report));
  expect(discuss).not.toHaveBeenCalled();
  rerender({ checking: false, loading: false });
  expect(result.current.actions.canDiscuss).toBe(true);
  act(() => result.current.actions.discussReport(report));
  expect(discuss).toHaveBeenCalledTimes(1);
});

test("only an explicit discussion projects the three public sections into AI", () => {
  mockPath = "/rooms/sample";
  const { result, open, discuss } = setup();
  act(() => result.current.actions.openAI());
  expect(open).toHaveBeenCalledTimes(1);
  expect(discuss).not.toHaveBeenCalled();
  act(() => result.current.navigation.onPanelChange("closed"));
  const sections = { commonAndDifferences: "共同点", adviceForBoth: "建议", nextSteps: "下一步" };
  const report = { status: "ready" as const, scenarioId: "pause" as const, sections: { ...sections, answers: ["private"] }, invite: "private" };
  act(() => result.current.actions.discussReport(report));
  expect(discuss).toHaveBeenCalledWith({ status: "ready", scenarioId: "pause", sections });
  expect(mockRouter.push).not.toHaveBeenCalled();
  expect(result.current.navigation.panel).toBe("half");
});

test.each(["half", "full"] as const)("resumes %s after repeated memory shortcuts and citations without reopening chat", size => {
  const { result, rerender, open } = setup();
  act(() => result.current.navigation.onPanelChange(size));
  for (const id of [undefined, "card-id"]) {
    // The overlay requests close and navigation in the same press handler.
    const { onPanelChange, onOpenMemory } = result.current.navigation;
    act(() => {
      onPanelChange("closed");
      onOpenMemory(id);
    });
    mockPath = "/memory";
    rerender("first");
    expect(result.current.navigation.panel).toBe("closed");
    mockPath = "/";
    rerender("first");
    expect(result.current.navigation.panel).toBe(size);
  }
  expect(open).toHaveBeenCalledTimes(1);
});
