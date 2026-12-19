import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { darkTheme as theme } from "../design/theme";
import { SecondaryButton } from "./secondary-button";
import { StickyActionBar, StickyActionSpacer, STICKY_ACTION_BAR_CONTENT_INSET } from "./sticky-action-bar";
import { TextAction } from "./text-action";

test("SecondaryButton has a 48-point bordered target and explicit disabled/loading semantics", () => {
  const onPress = jest.fn();
  const { rerender } = render(<SecondaryButton disabled label="稍后再看" onPress={onPress} />);
  const disabled = screen.getByRole("button", { name: "稍后再看" });
  expect(disabled).toHaveStyle({ minHeight: 48, minWidth: 44, width: "100%" });
  expect(disabled).toHaveProp("accessibilityState", { busy: false, disabled: true });
  expect(screen.getByText("不可用")).toBeTruthy();
  fireEvent.press(disabled);
  expect(onPress).not.toHaveBeenCalled();

  rerender(<SecondaryButton label="保存" loading onPress={onPress} />);
  expect(screen.getByText("加载中")).toBeTruthy();
  expect(screen.getByRole("button", { name: "保存" })).toHaveProp(
    "accessibilityState", { busy: true, disabled: true },
  );
});

test("SecondaryButton uses the 3:1 interactive border in its default state", () => {
  render(<SecondaryButton label="稍后再看" onPress={jest.fn()} />);
  expect(screen.getByRole("button", { name: "稍后再看" })).toHaveStyle({
    borderColor: theme.color.interactiveBorder,
    borderWidth: 1,
  });
});

test("inline SecondaryButton keeps its intrinsic width in a horizontal scroller", () => {
  render(<SecondaryButton inline label="自定义专题" onPress={jest.fn()} />);
  const button = screen.getByRole("button", { name: "自定义专题" });
  expect(button).toHaveStyle({ flexShrink: 0, width: "auto", minHeight: 48 });
  expect(screen.getByText("自定义专题")).toHaveProp("numberOfLines", 1);
});

test("accent SecondaryButton uses the theme's primary contrast colors", () => {
  render(<SecondaryButton accent inline label="友情" onPress={jest.fn()} />);
  expect(screen.getByRole("button", { name: "友情" })).toHaveStyle({
    backgroundColor: theme.color.primary,
    borderColor: theme.color.primary,
  });
  expect(screen.getByText("友情")).toHaveStyle({ color: theme.color.onPrimary });
});

test("an inline selection stays named, checked visually and selected for assistive technology", () => {
  const { rerender } = render(<SecondaryButton inline selected label="友情" onPress={jest.fn()} />);
  const action = screen.getByRole("button", { name: "友情", selected: true });
  expect(action).toHaveStyle({ backgroundColor: theme.color.primary });
  expect(screen.getByText("✓")).toHaveStyle({ color: theme.color.onPrimary });
  rerender(<SecondaryButton inline selected={false} label="友情" onPress={jest.fn()} />);
  expect(screen.getByRole("button", { name: "友情", selected: false })).toHaveStyle({ backgroundColor: theme.color.surface });
  expect(screen.queryByText("✓")).toBeNull();
  rerender(<SecondaryButton inline disabled selected label="友情" onPress={jest.fn()} />);
  expect(screen.getByRole("button", { name: "友情", selected: true })).toBeDisabled();
  expect(screen.queryByText("不可用")).toBeNull();
});

test("accent action status remains legible if the caller locks the button while loading", () => {
  render(<SecondaryButton accent disabled loading label="重试" onPress={jest.fn()} />);
  expect(screen.getByRole("button", { name: "重试" })).toHaveStyle({ backgroundColor: theme.color.primary, opacity: 1 });
  expect(screen.getByText("加载中")).toHaveStyle({ color: theme.color.onPrimary });
  expect(screen.queryByText("不可用")).toBeNull();
});

test("SecondaryButton and TextAction expose the approved focus treatment", () => {
  render(<><SecondaryButton label="返回" onPress={jest.fn()} /><TextAction label="来源与说明" onPress={jest.fn()} underlined /></>);
  for (const label of ["返回", "来源与说明"]) {
    const action = screen.getByRole("button", { name: label });
    fireEvent(action, "focus");
    expect(action).toHaveStyle({ outlineColor: theme.color.focus, outlineOffset: 2, outlineWidth: 2 });
  }
  expect(screen.getByText("来源与说明")).toHaveStyle({ textDecorationLine: "underline" });
});

test("TextAction remains discoverable with a 44-point target and blocks disabled activation", () => {
  const onPress = jest.fn();
  render(<TextAction disabled label="暂时不回答" onPress={onPress} />);
  const action = screen.getByRole("button", { name: "暂时不回答" });
  expect(action).toHaveStyle({ minHeight: 44, minWidth: 44 });
  expect(action).toHaveProp("accessibilityState", { busy: false, disabled: true });
  expect(screen.getByText("不可用")).toBeTruthy();
  fireEvent.press(action);
  expect(onPress).not.toHaveBeenCalled();
});

test("TextAction blocks loading activation with busy semantics and visible status", () => {
  const onPress = jest.fn();
  render(<TextAction label="复制文字" loading onPress={onPress} />);
  const action = screen.getByRole("button", { name: "复制文字" });
  expect(action).toHaveProp("accessibilityState", { busy: true, disabled: true });
  expect(screen.getByText("加载中")).toBeTruthy();
  fireEvent.press(action);
  expect(onPress).not.toHaveBeenCalled();
});

test("text actions give immediate pressed feedback with reduced motion enabled", () => {
  render(<TextAction label="了解更多" onPress={jest.fn()} />);
  const action = screen.getByRole("button", { name: "了解更多" });
  fireEvent(action, "responderGrant", { nativeEvent: {}, persist: jest.fn() });
  expect(action).toHaveStyle({ backgroundColor: theme.color.surfacePressed });
});

test("TextAction can expose a clearer VoiceOver label than its visible copy", () => {
  render(
    <TextAction
      accessibilityLabel="打开内界官网信息来源"
      label="查看完整信息来源"
      onPress={jest.fn()}
    />,
  );

  expect(screen.getByRole("button", { name: "打开内界官网信息来源" })).toHaveTextContent("查看完整信息来源");
});

test("StickyActionBar provides a raised continuous surface without swallowing child semantics", () => {
  render(<StickyActionBar testID="sticky"><Text>操作</Text></StickyActionBar>);
  expect(screen.getByTestId("sticky")).toHaveStyle({
    backgroundColor: theme.color.canvasRaised,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    width: "100%",
  });
  expect(screen.getByText("操作")).toBeTruthy();
  expect(screen.getByTestId("sticky-safe-area")).toHaveProp("edges", {
    bottom: "additive", left: "off", right: "off", top: "off",
  });
});

test("StickyActionSpacer exposes the minimum content inset that prevents action overlap", () => {
  render(<StickyActionSpacer bottomInset={12} testID="spacer" />);
  expect(STICKY_ACTION_BAR_CONTENT_INSET).toBe(76);
  expect(screen.getByTestId("spacer")).toHaveStyle({ height: 88 });
});
