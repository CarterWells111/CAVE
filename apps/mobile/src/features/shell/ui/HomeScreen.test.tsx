import { fireEvent, render, screen } from "@testing-library/react-native";
import { HomeAvatar, HomeScreen } from "./HomeScreen";

const actions = () => ({ onOpenSample: jest.fn(), onOpenScenario: jest.fn() });

test("shows a compact brand/account header and seven journey destinations without record metadata", () => {
  const onOpen = jest.fn();
  const callbacks = actions();
  render(<HomeScreen profileAction={<HomeAvatar onOpen={onOpen} />} {...callbacks} />);
  expect(screen.getByText("CAVE 内界")).toBeTruthy();
  expect(screen.getByText("选择一段旅程")).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(9);
  fireEvent.press(screen.getByRole("button", { name: "打开旅程 03，主动与拒绝" }));
  fireEvent.press(screen.getByRole("button", { name: "体验第一次过夜" }));
  fireEvent.press(screen.getByRole("button", { name: "我的" }));
  expect(callbacks.onOpenSample).toHaveBeenCalledWith("journey-03");
  expect(callbacks.onOpenScenario).toHaveBeenCalledTimes(1);
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/最近手记|沟通草稿|已有进行中的回顾/u)).toBeNull();
});

test("the guest avatar is a single accessible target without a login prompt", () => {
  const onOpen = jest.fn();
  render(<HomeAvatar onOpen={onOpen} />);
  const avatar = screen.getByRole("button", { name: "我的" });
  expect(avatar).toHaveStyle({ width: 44, height: 44 });
  fireEvent.press(avatar);
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "登录" })).toBeNull();
});

test("shows a keyboard focus ring on the compact account entry", () => {
  render(<HomeAvatar onOpen={jest.fn()} />);
  const button = screen.getByRole("button", { name: "我的" });
  fireEvent(button, "focus");
  expect(button).toHaveStyle({ outlineWidth: 2 });
  fireEvent(button, "blur");
  expect(button).toHaveStyle({ outlineWidth: 0 });
});

test("renders loading and retryable errors without exposing map nodes", () => {
  const retry = jest.fn();
  const callbacks = actions();
  const { rerender } = render(<HomeScreen loadState="loading" {...callbacks} />);
  expect(screen.getByRole("status")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "体验第一次过夜" })).toBeNull();
  rerender(<HomeScreen loadState="error" onRetry={retry} {...callbacks} />);
  fireEvent.press(screen.getByRole("button", { name: "重试" }));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("旅程 01")).toBeNull();
  rerender(<HomeScreen {...callbacks} />);
  expect(screen.getByText("旅程 01")).toBeTruthy();
});


test("map guidance opens and closes without opening or changing a journey", () => {
  const callbacks = actions();
  render(<HomeScreen {...callbacks} />);
  expect(screen.queryByText("没有固定顺序，从此刻想探索的地方开始。")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "选择一段旅程，帮助" }));
  expect(screen.getByText("没有固定顺序，从此刻想探索的地方开始。")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "关闭选择一段旅程 · 帮助" }));
  expect(screen.getByText("旅程 06")).toBeTruthy();
  expect(callbacks.onOpenSample).not.toHaveBeenCalled();
  expect(callbacks.onOpenScenario).not.toHaveBeenCalled();
});
