import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import type { OverlayProps } from "../cave-bridge";
import { CaveLauncher } from "./CaveLauncher";

function launcherProps() {
  return {
    panel: "closed", onPanelChange: jest.fn(),
    greeting: "早上好。今天想从哪件事聊起？", onDismissGreeting: jest.fn(),
    messages: [], suggestions: [], draft: "", onDraftChange: jest.fn(), onSend: jest.fn(),
    busy: false, error: null, remaining: 50, onRetry: jest.fn(),
    onOpenRooms: jest.fn(), onOpenMemory: jest.fn(),
  } satisfies OverlayProps;
}

it("keeps the launcher inside the safe area and passes touches outside the controls through", () => {
  const props = launcherProps();
  render(
    <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 34, left: 0, right: 20 }}>
      <CaveLauncher {...props} />
    </SafeAreaInsetsContext.Provider>,
  );
  expect(screen.getByTestId("cave-launcher")).toHaveStyle({ bottom: 51, right: 35 });
  expect(screen.getByTestId("cave-launcher")).toHaveProp("pointerEvents", "box-none");
  fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  expect(props.onPanelChange.mock.calls).toEqual([["half"]]);
  expect(props.onDismissGreeting).not.toHaveBeenCalled();
  expect(props.onSend).not.toHaveBeenCalled();
});

it("keeps the invitation until explicitly dismissed without opening chat", () => {
  jest.useFakeTimers();
  try {
    const props = launcherProps();
    const { rerender } = render(<CaveLauncher {...props} />);
    act(() => { jest.advanceTimersByTime(60 * 60 * 1000); });
    expect(screen.getByText(props.greeting)).toBeVisible();
    expect(props.onDismissGreeting).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole("button", { name: "忽略问候" }));
    expect(props.onDismissGreeting.mock.calls).toEqual([[]]);
    expect(props.onPanelChange).not.toHaveBeenCalled();
    expect(props.onSend).not.toHaveBeenCalled();
    rerender(<CaveLauncher {...props} greeting={null} />);
    expect(screen.queryByText(props.greeting)).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "内界 AI" })).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

it("accepts an invitation without forwarding event data or sending a message", () => {
  const props = launcherProps();
  render(<CaveLauncher {...props} />);
  fireEvent.press(screen.getByRole("button", { name: props.greeting }), { nativeEvent: {} });
  expect(props.onDismissGreeting.mock.calls).toEqual([[]]);
  expect(props.onPanelChange.mock.calls).toEqual([["half"]]);
  expect(props.onDraftChange).not.toHaveBeenCalled();
  expect(props.onSend).not.toHaveBeenCalled();
});
