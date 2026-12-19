import { fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { darkTheme } from "../../../core/design/theme";
import { LongTermBottomNav } from "./LongTermBottomNav";
import { MAIN_TAB_DESTINATIONS } from "./long-term-navigation";

test("renders five compact vector destinations with color and icon size as the only selected emphasis", () => {
  const navigate = jest.fn();
  render(<LongTermBottomNav activeTab="ai" navigate={navigate} />);

  const tabs = screen.getAllByRole("tab");
  expect(tabs).toHaveLength(5);
  expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual(["旅程", "房间", "内界手记", "AI", "我的"]);

  const selectedTab = screen.getByRole("tab", { name: "AI" });
  const inactiveTab = screen.getByRole("tab", { name: "内界手记" });
  expect(selectedTab.props.accessibilityState).toEqual({ disabled: false, selected: true });
  expect(inactiveTab.props.accessibilityState).toEqual({ disabled: false, selected: false });
  expect(StyleSheet.flatten(selectedTab.props.style)).toEqual(expect.objectContaining({
    backgroundColor: darkTheme.color.surface,
    borderWidth: 0,
  }));
  expect(StyleSheet.flatten(inactiveTab.props.style)).toEqual(expect.objectContaining({
    backgroundColor: darkTheme.color.surface,
    borderWidth: 0,
  }));
  expect(screen.getByText("sparkles-outline")).toHaveProp("color", darkTheme.color.primary);
  expect(screen.getByText("sparkles-outline")).toHaveProp("size", 24);
  expect(screen.getByText("book-outline")).toHaveProp("color", darkTheme.color.textSecondary);
  expect(screen.getByText("book-outline")).toHaveProp("size", 20);
  expect(screen.queryByRole("tab", { name: "练习" })).toBeNull();
  expect(screen.queryByText("当前")).toBeNull();

  fireEvent.press(screen.getByRole("tab", { name: "我的" }));
  expect(navigate).toHaveBeenCalledWith("profile");
});

test("keeps every destination touchable at 44 by 44 and supports no active tab", () => {
  render(<LongTermBottomNav navigate={jest.fn()} />);

  expect(screen.getByTestId("long-term-bottom-nav-safe-area")).toHaveProp(
    "edges",
    expect.objectContaining({ bottom: "additive" }),
  );
  expect(StyleSheet.flatten(screen.getByTestId("long-term-bottom-nav-content").props.style)).toEqual(
    expect.objectContaining({ minHeight: 48, paddingVertical: 0 }),
  );
  for (const tab of screen.getAllByRole("tab")) {
    expect(StyleSheet.flatten(tab.props.style)).toEqual(expect.objectContaining({ minHeight: 44, minWidth: 44 }));
    expect(tab.props.accessibilityState).toEqual({ disabled: false, selected: false });
  }
  for (const tab of ["journey", "rooms", "journal", "ai", "profile"]) {
    expect(StyleSheet.flatten(screen.getByTestId(`long-term-tab-content-${tab}`).props.style)).toEqual(
      expect.objectContaining({ width: "100%", paddingVertical: 4 }),
    );
  }
  expect(screen.queryByText("当前")).toBeNull();
});

test("renders only the supplied main tab destinations", () => {
  render(<LongTermBottomNav destinations={MAIN_TAB_DESTINATIONS} navigate={jest.fn()} />);

  expect(screen.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel)).toEqual([
    "旅程",
    "房间",
    "内界手记",
    "AI",
    "我的",
  ]);
  expect(screen.queryByRole("tab", { name: "练习" })).toBeNull();
});

test("shows focus and press feedback without switching tabs until release", () => {
  const navigate = jest.fn();
  render(<LongTermBottomNav activeTab="journal" navigate={navigate} />);
  const tab = screen.getByRole("tab", { name: "房间" });
  fireEvent(tab, "focus");
  expect(tab).toHaveStyle({ outlineWidth: darkTheme.border.focusWidth, outlineColor: darkTheme.color.focus });
  fireEvent(tab, "blur");
  expect(tab).toHaveStyle({ outlineWidth: 0 });
  fireEvent(tab, "responderGrant", { nativeEvent: {}, persist: jest.fn() });
  expect(tab).toHaveStyle({ backgroundColor: darkTheme.color.surfacePressed });
  expect(screen.getByRole("tab", { name: "内界手记", selected: true })).toBeTruthy();
  expect(navigate).not.toHaveBeenCalled();
});

test("keeps all current destinations visible but inert while journey navigation is locked", () => {
  const navigate = jest.fn();
  render(<LongTermBottomNav disabled navigate={navigate} />);

  for (const tab of screen.getAllByRole("tab")) {
    expect(tab).toHaveProp("accessibilityState", expect.objectContaining({ disabled: true }));
    fireEvent.press(tab);
  }
  expect(navigate).not.toHaveBeenCalled();
});
