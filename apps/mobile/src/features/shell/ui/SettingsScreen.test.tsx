import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";

import { darkTheme, lightTheme, type AppTheme } from "../../../core/design/theme";
import { ThemeProvider } from "../../../core/design/theme-provider";
import { SettingsScreen } from "./SettingsScreen";

function renderScreen(overrides: Partial<React.ComponentProps<typeof SettingsScreen>> = {}) {
  const props = {
    account: { status: "signedOut" as const, onSignIn: jest.fn() },
    appearancePreference: "system" as const,
    appearanceSaving: false,
    onOpenAccountPrivacy: jest.fn(),
    onAppearancePreferenceChange: jest.fn(async () => undefined),
    onBack: jest.fn(),
    resolvedTheme: "dark" as const,
    ...overrides
  };
  render(<SettingsScreen {...props} />);
  return props;
}

async function renderThemedScreen(theme: AppTheme) {
  const props = {
    appearancePreference: "system" as const,
    appearanceSaving: false,
    onOpenAccountPrivacy: jest.fn(),
    onAppearancePreferenceChange: jest.fn(async () => undefined),
    onBack: jest.fn(),
    resolvedTheme: theme.name,
  };
  render(
    <ThemeProvider repository={{ load: async () => theme.name, save: async () => undefined }}>
      <SettingsScreen {...props} />
    </ThemeProvider>,
  );
  await screen.findByRole("header", { name: "设置" });
}

afterEach(() => {
  jest.restoreAllMocks();
});

test("explains login and memory access without retired permissions", () => {
  renderScreen();
  fireEvent.press(screen.getByRole("button", { name: "设置，帮助" }));
  expect(screen.getByText(/使用 AI、记忆卡片和双人空间需要登录/u)).toBeTruthy();
  expect(screen.getByText(/记忆卡片会随账号同步/u)).toBeTruthy();
  expect(screen.getByText(/你允许查看的相关记忆/u)).toHaveTextContent(/共同报告中点「聊一聊」/u);
  expect(screen.queryByText(/日记|手记|帮我批准|回顾/u)).toBeNull();
});

test("offers avatar selection, restore-default, and cancel through a native alert", () => {
  const chooseAvatar = jest.fn(async () => undefined);
  const removeAvatar = jest.fn(async () => undefined);
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  renderScreen({
    account: {
      chooseAvatar,
      email: "person@example.com",
      profile: { displayName: "阿岚" },
      removeAvatar,
      status: "ready",
    },
  });

  fireEvent.press(screen.getByRole("button", { name: "更改头像" }));
  expect(alert).toHaveBeenCalledTimes(1);
  const buttons = alert.mock.calls[0]![2]!;
  expect(buttons.map((button) => button.text)).toEqual(["从相册选择", "恢复默认头像", "取消"]);
  buttons[0]!.onPress?.();
  buttons[1]!.onPress?.();
  expect(chooseAvatar).toHaveBeenCalledTimes(1);
  expect(removeAvatar).toHaveBeenCalledTimes(1);
});

test("validates a trimmed 1–24 Unicode-character nickname before saving", async () => {
  const saveDisplayName = jest.fn(async () => undefined);
  renderScreen({
    account: {
      email: "person@example.com",
      profile: { displayName: "原昵称" },
      saveDisplayName,
      status: "ready",
    },
  });

  fireEvent.press(screen.getByRole("button", { name: "更改昵称" }));
  const input = screen.getByLabelText("昵称");
  fireEvent.changeText(input, "   ");
  fireEvent.press(screen.getByRole("button", { name: "保存昵称" }));
  expect(screen.getByRole("alert")).toHaveTextContent("昵称需要 1–24 个字符。");
  expect(saveDisplayName).not.toHaveBeenCalled();

  fireEvent.changeText(input, "🌿".repeat(25));
  fireEvent.press(screen.getByRole("button", { name: "保存昵称" }));
  expect(saveDisplayName).not.toHaveBeenCalled();

  fireEvent.changeText(input, "  新昵称  ");
  fireEvent.press(screen.getByRole("button", { name: "保存昵称" }));
  await waitFor(() => expect(saveDisplayName).toHaveBeenCalledWith("新昵称"));
  expect(screen.queryByLabelText("昵称")).toBeNull();
});

test("keeps the nickname editor open with a neutral error when saving fails", async () => {
  renderScreen({
    account: {
      email: "person@example.com",
      profile: { displayName: "原昵称" },
      saveDisplayName: jest.fn(async () => { throw new Error("private file path"); }),
      status: "ready",
    },
  });

  fireEvent.press(screen.getByRole("button", { name: "更改昵称" }));
  fireEvent.changeText(screen.getByLabelText("昵称"), "新昵称");
  fireEvent.press(screen.getByRole("button", { name: "保存昵称" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("账号资料未保存，请重试。");
  expect(screen.getByLabelText("昵称")).toBeTruthy();
  expect(screen.queryByText(/private file path/u)).toBeNull();
});

test("offers accessible system, light and dark appearance choices and a back action", () => {
  const props = renderScreen();

  fireEvent.press(screen.getByRole("button", { name: "外观，跟随系统" }));
  expect(screen.getByText("当前：深色")).toBeTruthy();
  expect(screen.getByRole("radio", { name: /跟随系统/u }).props.accessibilityState)
    .toEqual(expect.objectContaining({ checked: true }));
  expect(screen.getByRole("radio", { name: "亮色" }).props.accessibilityState)
    .toEqual(expect.objectContaining({ checked: false }));
  expect(screen.getByRole("radio", { name: "深色" }).props.accessibilityState)
    .toEqual(expect.objectContaining({ checked: false }));

  fireEvent.press(screen.getByRole("radio", { name: "亮色" }));
  expect(props.onAppearancePreferenceChange).toHaveBeenCalledWith("light");
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  expect(props.onBack).toHaveBeenCalledTimes(1);
});

test("closing appearance choices preserves the saved preference", () => {
  const props = renderScreen();
  fireEvent.press(screen.getByRole("button", { name: "外观，跟随系统" }));
  expect(screen.getByRole("radio", { name: /跟随系统/u, checked: true })).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "关闭外观" }));
  expect(props.onAppearancePreferenceChange).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "外观，跟随系统" })).toBeTruthy();
});

test("appearance choices cannot open during a preference save", () => {
  const props = renderScreen({ appearanceSaving: true });
  const trigger = screen.getByRole("button", { name: "外观，跟随系统" });
  expect(trigger).toBeDisabled();
  fireEvent.press(trigger);
  expect(screen.queryByRole("radio")).toBeNull();
  expect(props.onAppearancePreferenceChange).not.toHaveBeenCalled();
});

test.each([darkTheme, lightTheme])("keeps appearance selection readable in the $name theme", async (theme) => {
  await renderThemedScreen(theme);
  const field = screen.getByRole("button", { name: "外观，跟随系统" });
  expect(field).toHaveStyle({ backgroundColor: theme.color.surface });
  fireEvent.press(field);
  expect(screen.getByRole("radio", { name: "亮色" })).toHaveStyle({ backgroundColor: theme.color.surface });
});

test.each([darkTheme, lightTheme])("uses the $name theme on the settings page background", async (theme) => {
  await renderThemedScreen(theme);

  expect(screen.getByTestId("settings-scroll")).toHaveStyle({
    backgroundColor: theme.color.background,
  });
});

test("shows a safe retryable message when an appearance choice cannot be saved", async () => {
  renderScreen({
    onAppearancePreferenceChange: jest.fn(async () => {
      throw new Error("private storage path");
    }),
  });
  fireEvent.press(screen.getByRole("button", { name: "外观，跟随系统" }));
  fireEvent.press(screen.getByRole("radio", { name: "亮色" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("外观设置未保存，请重试。");
  expect(screen.queryByText(/private storage path/u)).toBeNull();
});

test("guest settings keeps account privacy behind the last navigation row", () => {
  const props = renderScreen();
  expect(screen.queryByRole("button", { name: "删除全部本机数据" })).toBeNull();
  expect(screen.queryByRole("button", { name: "退出登录" })).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
  const rows = screen.getAllByRole("button");
  expect(rows[rows.length - 1]).toHaveTextContent(/账号与隐私/);
  fireEvent.press(screen.getByRole("button", { name: "账号与隐私，数据保存与账号安全" }));
  expect(props.onOpenAccountPrivacy).toHaveBeenCalledTimes(1);
});

test("logout is separate from deletion, requires confirmation and supports cancellation", async () => {
  const logout = jest.fn(async () => undefined);
  renderScreen({ session: { signedIn: true, logout }, account: { status: "ready" } });
  expect(screen.queryByRole("button", { name: "删除账号" })).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "退出登录" }));
  expect(screen.getByText(/重新登录后才能使用 AI、记忆卡片和双人空间/u)).toBeTruthy();
  expect(screen.queryByText(/手记|帮我批准|回顾/u)).toBeNull();
  expect(logout).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "取消退出" }));
  expect(logout).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "退出登录" }));
  fireEvent.press(screen.getByRole("button", { name: "确认退出登录" }));
  await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("button", { name: "确认退出登录" })).toBeNull();
});

test("logout blocks duplicates and still offers retry if local cleanup fails after sign-out", async () => {
  let fail!: (error: Error) => void;
  const logout = jest.fn(async () => undefined as void)
    .mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject; }));
  const page = (signedIn: boolean) => (
    <SettingsScreen
      appearancePreference="system" appearanceSaving={false} resolvedTheme="light"
      onOpenAccountPrivacy={jest.fn()} onAppearancePreferenceChange={jest.fn()} onBack={jest.fn()}
      session={{ signedIn, logout }}
    />
  );
  const view = render(page(true));
  fireEvent.press(screen.getByRole("button", { name: "退出登录" }));
  const confirm = screen.getByRole("button", { name: "确认退出登录" });
  fireEvent.press(confirm);
  fireEvent.press(confirm);
  expect(logout).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "取消退出" })).toBeDisabled();
  view.rerender(page(false));
  await act(async () => fail(new Error("private path")));
  expect(screen.getByRole("alert")).toHaveTextContent("退出尚未完成，请重试。");
  expect(screen.queryByText("private path")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "确认退出登录" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(logout).toHaveBeenCalledTimes(2);
});

test("the nickname editor allows submit from the keyboard without double saving", async () => {
  let finishSaving!: () => void;
  const pendingSave = new Promise<void>(resolve => { finishSaving = resolve; });
  const saveDisplayName = jest.fn(() => pendingSave);
  renderScreen({ account: { status: "ready", profile: { displayName: "原昵称" }, saveDisplayName } });
  fireEvent.press(screen.getByRole("button", { name: "更改昵称" }));
  expect(screen.getByTestId("bottom-sheet-scroll").props.automaticallyAdjustKeyboardInsets).toBe(true);
  const input = screen.getByLabelText("昵称");
  fireEvent.changeText(input, "  星星  ");
  fireEvent(input, "submitEditing");
  expect(saveDisplayName).toHaveBeenCalledTimes(1);
  expect(saveDisplayName).toHaveBeenCalledWith("星星");
  const save = screen.getByRole("button", { name: "保存昵称" });
  expect(save).toBeDisabled();
  fireEvent.press(save);
  expect(saveDisplayName).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("昵称")).toHaveProp("editable", false);

  await act(async () => finishSaving());
  expect(screen.queryByLabelText("昵称")).toBeNull();
  expect(saveDisplayName).toHaveBeenCalledTimes(1);
});
