import { act, fireEvent, render, renderAsync, screen } from "@testing-library/react-native";
import { Dimensions, ScrollView } from "react-native";

import { InMemoryAppearancePreferencesRepository } from "../../../../core/design/appearance-preferences";
import { lightTheme } from "../../../../core/design/theme";
import { ThemeProvider } from "../../../../core/design/theme-provider";
import { JourneyGuidedScrollScreen } from "../guided-scroll-screen";
import { PrefacePage } from "./preface-page";

const mockScrollToTop = jest.fn();
jest.mock("../../../../core/ui/Screen", () => ({
  ...jest.requireActual("../../../../core/ui/Screen"),
  useScreenScroll: () => ({ scrollToTop: mockScrollToTop }),
}));

function press(name: string) {
  fireEvent.press(screen.getByRole("button", { name }));
}

test("a small screen with enlarged text uses only the parent scroll view through all steps", async () => {
  const dimensions = jest.spyOn(Dimensions, "get").mockReturnValue({ width: 320, height: 568, fontScale: 1.6, scale: 2 });
  const repository = new InMemoryAppearancePreferencesRepository();
  await repository.save("light");
  try {
    const view = await renderAsync(
      <ThemeProvider repository={repository}>
        <JourneyGuidedScrollScreen contentSafeAreaTop>
          <PrefacePage actionLabel="我已了解" onConfirm={jest.fn()} />
        </JourneyGuidedScrollScreen>
      </ThemeProvider>,
    );
    expect(screen.getByRole("header")).toHaveStyle({ color: lightTheme.color.text });
    for (const label of ["看看怎么聊", "下一步", "我已了解"]) {
      expect(view.UNSAFE_getAllByType(ScrollView)).toHaveLength(1);
      expect(screen.getByRole("button", { name: label })).not.toBeDisabled();
      if (label !== "我已了解") press(label);
    }
  } finally {
    dimensions.mockRestore();
  }
});

test("the topic prompt and example heading stay concise on a 320 point screen at normal text size", () => {
  const dimensions = jest.spyOn(Dimensions, "get").mockReturnValue({ width: 320, height: 568, fontScale: 1, scale: 2 });
  try {
    render(<PrefacePage actionLabel="我已了解" onConfirm={jest.fn()} />);
    expect(screen.getByText("六段旅程，任选一个话题试试。")).toBeTruthy();
    press("看看怎么聊");
    expect(screen.getByRole("header", { name: "有些话，先在这里试试" })).toBeTruthy();
  } finally {
    dimensions.mockRestore();
  }
});

test("a display-only default topic works without any input, login or persistence", async () => {
  mockScrollToTop.mockClear();
  const onConfirm = jest.fn();
  const onSignIn = jest.fn();
  render(<PrefacePage actionLabel="我已了解" onConfirm={onConfirm} onSignIn={onSignIn} />);
  expect(screen.getByTestId("journey-preface")).toBeTruthy();
  expect(screen.getByRole("header", { name: "从妳在意的事开始" })).toBeTruthy();
  expect(screen.queryByText(/称呼|登录|开启旅程/u)).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByRole("button", { name: "主动与接受拒绝", selected: true })).toBeTruthy();
  expect(screen.queryByText("我已了解")).toBeNull();
  press("看看怎么聊");
  expect(screen.getByText("我想靠近，又想慢一点，怎么说？")).toBeTruthy();
  expect(screen.getByText(/今天我们先抱一会儿/u)).toBeTruthy();
  expect(screen.getByText("记忆卡片 · 示例")).toBeTruthy();
  expect(screen.getByText("按自己的节奏靠近")).toBeTruthy();
  expect(screen.getByText(/登录后，点右下角的内界图标就能聊。\s*这段示例不会保存。/u)).toBeTruthy();
  expect(screen.queryByText("我已了解")).toBeNull();
  press("下一步");
  expect(screen.getByRole("header", { name: "内界声明" })).toBeTruthy();
  expect(screen.queryByText(/跳到声明|登录|称呼/u)).toBeNull();
  expect(mockScrollToTop).toHaveBeenCalledTimes(2);
  expect(onConfirm).not.toHaveBeenCalled();
  await act(async () => { press("我已了解"); });
  expect(onConfirm.mock.calls).toEqual([[]]);
  expect(onSignIn).not.toHaveBeenCalled();
});

test.each(["你", "妳"] as const)("respects %s and switches the question, reply and example memory together", address => {
  const onConfirm = jest.fn();
  render(<PrefacePage legacyAddress={address} actionLabel="我已了解" onConfirm={onConfirm} />);
  expect(screen.getByText(`从${address}在意的事开始`)).toBeTruthy();
  press("认识身体");
  press("看看怎么聊");
  expect(screen.getByText(/我有点紧张/u)).toBeTruthy();
  expect(screen.getByText(new RegExp(address + "现在想做什么", "u"))).toBeTruthy();
  expect(screen.getByText("听懂身体的感受")).toBeTruthy();
  press("返回");
  expect(screen.getByRole("button", { name: "认识身体", selected: true })).toBeTruthy();
  press("亲密之后，听听自己");
  press("看看怎么聊");
  expect(screen.getByText(/我想一个人静一静/u)).toBeTruthy();
  expect(screen.getByText(new RegExp(address + "可以告诉对方", "u"))).toBeTruthy();
  expect(screen.getByText("给自己一点独处时间")).toBeTruthy();
  expect(screen.queryByText("听懂身体的感受")).toBeNull();
  press("下一步");
  expect(screen.getByText(`写给${address}`)).toBeTruthy();
  expect(onConfirm).not.toHaveBeenCalled();
});

test.each([1, 2])("skip on step %i goes to the mandatory statement and back restores the source", step => {
  const onConfirm = jest.fn();
  render(<PrefacePage actionLabel="我已了解" onConfirm={onConfirm} />);
  if (step === 2) press("看看怎么聊");
  press("跳到声明");
  expect(screen.getByRole("header", { name: "内界声明" })).toBeTruthy();
  expect(screen.queryByText("跳到声明")).toBeNull();
  press("返回");
  expect(screen.getByLabelText(`第 ${step} 步，共 3 步`)).toBeTruthy();
  expect(onConfirm).not.toHaveBeenCalled();
});

test("navigation cannot race confirmation of the statement", async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const onConfirm = jest.fn(() => pending);
  render(<PrefacePage actionLabel="我已了解" onConfirm={onConfirm} />);
  press("跳到声明");
  press("我已了解");
  expect(screen.getByRole("button", { name: "返回" })).toBeDisabled();
  press("返回");
  press("正在进入旅程…");
  expect(screen.getByText("内界声明")).toBeTruthy();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  await act(async () => finish());
});
