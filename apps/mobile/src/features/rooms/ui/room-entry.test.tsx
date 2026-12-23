import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import RoomsTab from "../../../../app/(tabs)/rooms";
import JoinRoute from "../../../../app/join";
import RoomStartRoute from "../../../../app/rooms/start";

const mockRouter = { push: jest.fn(), replace: jest.fn(), canGoBack: () => false };
const mockChange = jest.fn();
const mockConfirmAdult = jest.fn();
let mockAuth: { status: string; accountId?: string };
let mockAdultStatus: string;
let mockParams: { invite?: string; scenario?: string };

jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));
jest.mock("../../account/runtime/AccountPreferencesProvider", () => ({
  ...jest.requireActual<typeof import("../../account/runtime/AccountPreferencesProvider")>("../../account/runtime/AccountPreferencesProvider"),
  useOptionalAccountPreferences: () => ({ change: mockChange }),
}));
jest.mock("../../auth/runtime/AuthProvider", () => ({ useAuth: () => mockAuth }));
jest.mock("../../journey/runtime/JourneyRuntimeProvider", () => ({
  useAdultDeclaration: () => ({ status: mockAdultStatus, confirmAdult: mockConfirmAdult }),
  useOptionalJourneyRuntime: () => null,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = { status: "signedOut" };
  mockAdultStatus = "authorized";
  mockParams = {};
});

test("rooms are available only after login and return to the rooms tab", () => {
  const view = render(<RoomsTab />);
  expect(screen.queryByText("第一次过夜")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "登录后继续" }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/auth/email", params: { returnTo: "/(tabs)/rooms" } });
  mockAuth = { status: "signedIn", accountId: "alice" };
  view.rerender(<RoomsTab />);
  expect(screen.getByText("第一次过夜")).toBeTruthy();
  expect(screen.queryByText("说出暂停")).toBeNull();
  expect(screen.queryByText("调整靠近")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)");
});

test("underage exit persists the decision and never opens rooms even when signed in", async () => {
  mockAuth = { status: "signedIn", accountId: "alice" };
  mockAdultStatus = "public";
  render(<RoomsTab />);
  expect(screen.getByText(/继续即表示妳在本机作出自我声明/u)).toBeTruthy();
  expect(screen.queryByText("第一次过夜")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "我未满 18 岁" }));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/underage-exit"));
  expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("第一次过夜")).toBeNull();
  expect(mockChange).toHaveBeenCalledWith({ ageConfirmed: false });
  expect(mockConfirmAdult).not.toHaveBeenCalled();
  expect(mockRouter.push).not.toHaveBeenCalled();
});

test("a guest can resume the intended overnight creation after login", () => {
  mockParams = { scenario: "first-overnight" };
  render(<RoomStartRoute />);
  fireEvent.press(screen.getByRole("button", { name: "登录后继续" }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/auth/email", params: { returnTo: "/rooms/start?scenario=first-overnight" } });
});

test.each(["pause", "adjust"])("direct links cannot create legacy %s rooms", scenario => {
  mockAuth = { status: "signedIn", accountId: "alice" };
  mockParams = { scenario };
  render(<RoomStartRoute />);
  expect(screen.getByText("未找到情景")).toBeTruthy();
  expect(screen.queryByText("同意云端保存，创建房间")).toBeNull();
});

test("a valid invitation survives the login gate without joining automatically", () => {
  const invite = "opaque_token-1234567890";
  mockParams = { invite };
  render(<JoinRoute />);
  expect(screen.queryByLabelText("邀请令牌")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "登录后继续" }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/auth/email", params: { returnTo: `/join?invite=${invite}` } });
});
