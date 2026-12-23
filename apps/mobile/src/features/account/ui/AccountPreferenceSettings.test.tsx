import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { AccountPreferenceSettings } from "./AccountPreferenceSettings";
const mockChange = jest.fn(async () => undefined);
let mockPreferences = {
  ready: true,
  owner: null,
  preferences: { ageConfirmed: true, addressPreference: "妳" },
  change: mockChange,
};
jest.mock("../runtime/AccountPreferencesProvider", () => ({
  useOptionalAccountPreferences: () => mockPreferences,
}));
beforeEach(() => {
  jest.clearAllMocks();
  mockPreferences = {
    ready: true,
    owner: null,
    preferences: { ageConfirmed: true, addressPreference: "妳" },
    change: mockChange,
  };
});
test("adult settings hide the legacy address and closing performs no save", () => {
  render(<AccountPreferenceSettings onRevoke={jest.fn()} />);
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByText(/撤销后需重新确认/)).toBeNull();
  fireEvent.press(
    screen.getByRole("button", { name: "成年确认，已确认年满 18 岁" }),
  );
  expect(screen.getByText(/已有内容会保留/)).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "取消" }));
  expect(mockChange).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /称呼/u })).toBeNull();
  expect(screen.queryByText(/妳/u)).toBeNull();
});
test("revocation saves before navigating", async () => {
  const onRevoke = jest.fn();
  render(<AccountPreferenceSettings onRevoke={onRevoke} />);
  fireEvent.press(
    screen.getByRole("button", { name: "成年确认，已确认年满 18 岁" }),
  );
  fireEvent.press(screen.getByRole("button", { name: "撤销成年确认" }));
  await waitFor(() => expect(onRevoke).toHaveBeenCalledTimes(1));
  expect(mockChange).toHaveBeenCalledWith({ ageConfirmed: false });
});
test("failed revocation keeps the declaration and route", async () => {
  mockChange.mockRejectedValueOnce(new Error("private path"));
  const onRevoke = jest.fn();
  render(<AccountPreferenceSettings onRevoke={onRevoke} />);
  fireEvent.press(
    screen.getByRole("button", { name: "成年确认，已确认年满 18 岁" }),
  );
  fireEvent.press(screen.getByRole("button", { name: "撤销成年确认" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "设置暂时无法保存，请重试。",
  );
  expect(onRevoke).not.toHaveBeenCalled();
  expect(screen.queryByText("private path")).toBeNull();
});
