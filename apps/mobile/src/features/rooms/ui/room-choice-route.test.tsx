import { act, fireEvent, render, screen } from "@testing-library/react-native";
import RoomChoiceRoute from "../../../../app/rooms/choose";

const mockPush = jest.fn();
const mockPrepareFirstOvernight = jest.fn(async (_runtime: unknown) => { void _runtime; return "/journey/body-knowledge"; });
let mockScenario = "first-overnight";
let mockAdultStatus = "authorized";
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ scenario: mockScenario }),
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));
jest.mock("../../journey/runtime/JourneyRuntimeProvider", () => ({
  useAdultDeclaration: () => ({ status: mockAdultStatus }),
  useOptionalJourneyRuntime: () => ({ service: {} }),
}));
jest.mock("../../shell/application/journey-entry", () => ({
  ...jest.requireActual("../../shell/application/journey-entry"),
  prepareFirstOvernight: (runtime: unknown) => mockPrepareFirstOvernight(runtime),
}));

beforeEach(() => { jest.clearAllMocks(); mockScenario = "first-overnight"; mockAdultStatus = "authorized"; });

test("single overnight resumes the existing journey only after choosing single", async () => {
  render(<RoomChoiceRoute />);
  expect(mockPrepareFirstOvernight).not.toHaveBeenCalled();
  await act(async () => { fireEvent.press(screen.getByRole("button", { name: "一个人探索" })); });
  expect(mockPrepareFirstOvernight).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith("/journey/body-knowledge");
});

test("duo choice enters the separate cloud gate without touching the single journey", () => {
  render(<RoomChoiceRoute />);
  fireEvent.press(screen.getByRole("button", { name: "双人一起探索" }));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/rooms/start", params: { scenario: "first-overnight" } });
  expect(mockPrepareFirstOvernight).not.toHaveBeenCalled();
});

test("single journey preparation failure stays on the choice page and can retry", async () => {
  mockPrepareFirstOvernight.mockRejectedValueOnce(new Error("private draft error"));
  render(<RoomChoiceRoute />);
  await act(async () => { fireEvent.press(screen.getByRole("button", { name: "一个人探索" })); });
  expect(await screen.findByText("操作失败，请检查网络后重试。")).toBeTruthy();
  expect(screen.queryByText("private draft error")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByRole("button", { name: "一个人探索" })); });
  expect(mockPush).toHaveBeenCalledWith("/journey/body-knowledge");
});

test("a guest without an adult declaration must pass the age gate before starting even with a runtime", async () => {
  mockAdultStatus = "public";
  render(<RoomChoiceRoute />);
  await act(async () => { fireEvent.press(screen.getByRole("button", { name: "一个人探索" })); });
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/journey/adult-gate", params: { entry: "first-overnight" } });
  expect(mockPrepareFirstOvernight).not.toHaveBeenCalled();
});

test.each(["pause", "adjust", "unknown"])("old or unsupported choice links cannot start %s", scenario => {
  mockScenario = scenario;
  render(<RoomChoiceRoute />);
  expect(screen.getByText("未找到情景")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "双人一起探索" })).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
  expect(mockPrepareFirstOvernight).not.toHaveBeenCalled();
});
