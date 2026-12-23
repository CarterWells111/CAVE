import { fireEvent, render, screen } from "@testing-library/react-native";
import { ProfileScreen } from "./ProfileScreen";

function actions() {
  return { onBack: jest.fn(), onOpenMemory: jest.fn(), onOpenRooms: jest.fn(), onOpenSettings: jest.fn() };
}

test("only memory and rooms follow the read-only account portfolio", () => {
  const callbacks = actions();
  const view = render(<ProfileScreen {...callbacks}
    account={{ status: "ready", email: "person@example.com", profile: { displayName: "阿岚", avatarUri: "file:///me.png" } }} />);
  expect(screen.getByText("阿岚")).toBeTruthy();
  expect(screen.getByText("person@example.com")).toBeTruthy();
  const output = JSON.stringify(view.toJSON());
  expect(output.indexOf("阿岚")).toBeLessThan(output.indexOf("记忆卡片"));
  expect(output.indexOf("记忆卡片")).toBeLessThan(output.indexOf("双人空间"));
  expect(output).not.toMatch(/手记|我的卡片|回顾|成长记录|更改昵称|更改头像/u);
  expect(screen.getAllByRole("button")).toHaveLength(4);
  fireEvent.press(screen.getByRole("button", { name: "记忆卡片" }));
  fireEvent.press(screen.getByRole("button", { name: "双人空间" }));
  expect(callbacks.onOpenMemory).toHaveBeenCalledTimes(1);
  expect(callbacks.onOpenRooms).toHaveBeenCalledTimes(1);
});

test("keeps sign-in, back and settings available to visitors", () => {
  const onSignIn = jest.fn();
  const callbacks = actions();
  render(<ProfileScreen account={{ status: "signedOut", onSignIn }} {...callbacks} />);
  fireEvent.press(screen.getByRole("button", { name: "邮箱登录" }));
  fireEvent.press(screen.getByRole("button", { name: "设置" }));
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  expect(onSignIn).toHaveBeenCalledTimes(1);
  expect(callbacks.onOpenSettings).toHaveBeenCalledTimes(1);
  expect(callbacks.onBack).toHaveBeenCalledTimes(1);
});

test("account loading and retry do not block access to the two destinations", () => {
  const callbacks = actions();
  const onRetry = jest.fn();
  const view = render(<ProfileScreen account={{ status: "loading" }} {...callbacks} />);
  expect(screen.getByRole("status")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "记忆卡片" }));
  view.rerender(<ProfileScreen account={{ status: "error", onRetry }} {...callbacks} />);
  fireEvent.press(screen.getByRole("button", { name: "重试账号资料" }));
  fireEvent.press(screen.getByRole("button", { name: "双人空间" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
  expect(callbacks.onOpenMemory).toHaveBeenCalledTimes(1);
  expect(callbacks.onOpenRooms).toHaveBeenCalledTimes(1);
});
