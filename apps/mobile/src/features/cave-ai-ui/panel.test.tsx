import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { DeviceEventEmitter, Keyboard, PanResponder } from "react-native";

import type { OverlayProps, PanelSize } from "../cave-bridge";
import { CaveAiOverlay } from "./index";

function mountPanel(initial: PanelSize = "half") {
  const props = {
    panel: initial, onPanelChange: jest.fn(), greeting: null, onDismissGreeting: jest.fn(),
    messages: [{
      id: "a", role: "assistant", text: "你好",
      links: [{ id: "sample", kind: "reference", title: "我的兴趣" }],
    }], suggestions: [],
    draft: "暂存的草稿", onDraftChange: jest.fn(), onSend: jest.fn(), busy: false,
    error: null, remaining: 50, onRetry: jest.fn(), onOpenRooms: jest.fn(), onOpenMemory: jest.fn(),
  } satisfies OverlayProps;
  function Host() {
    const [panel, setPanel] = useState(initial);
    return (
      <CaveAiOverlay {...props} panel={panel} onPanelChange={(next) => {
        props.onPanelChange(next);
        setPanel(next);
      }} />
    );
  }
  render(<Host />);
  return props;
}

afterEach(() => {
  jest.restoreAllMocks();
});

it("opens at 60%, expands on focus and preserves the same input when the keyboard hides", () => {
  const props = mountPanel("closed");
  fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  expect(screen.getByTestId("cave-ai-panel")).toHaveStyle({ height: "60%" });
  expect(screen.getByTestId("cave-ai-safe-area").props.edges.bottom).toBe("additive");
  const input = screen.getByDisplayValue(props.draft);
  fireEvent(input, "focus");
  expect(screen.getByTestId("cave-ai-panel")).toHaveStyle({ height: "100%" });
  expect(screen.getByTestId("cave-ai-safe-area").props.edges.top).toBe("additive");
  act(() => {
    DeviceEventEmitter.emit("keyboardWillHide");
    DeviceEventEmitter.emit("keyboardDidHide");
  });
  fireEvent(input, "blur");
  expect(screen.getByDisplayValue(props.draft)).toBe(input);
  expect(props.onPanelChange.mock.calls).toEqual([["half"], ["full"]]);
  expect(props.onSend).not.toHaveBeenCalled();
});

it("allows toggling via the accessible handle, dismissing the keyboard only on descent", () => {
  const props = mountPanel();
  const dismiss = jest.spyOn(Keyboard, "dismiss");
  fireEvent.press(screen.getByRole("button", { name: "展开全屏" }));
  expect(dismiss).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "返回半屏" }));
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(props.onPanelChange.mock.calls).toEqual([["full"], ["half"]]);
});

it("captures only vertical handle drags and distinguishes small, single-step and long pulls", () => {
  const create = jest.spyOn(PanResponder, "create");
  const props = mountPanel();
  function gesture(dy: number, dx = 0) {
    const config = create.mock.calls.at(-1)?.[0];
    const movement = { dy, dx } as never;
    if (config?.onMoveShouldSetPanResponderCapture?.({} as never, movement)) {
      act(() => config.onPanResponderRelease?.({} as never, movement));
    }
  }
  gesture(-40, 80);
  gesture(12);
  expect(props.onPanelChange).not.toHaveBeenCalled();
  gesture(-40);
  gesture(42);
  gesture(-35);
  gesture(110);
  expect(props.onPanelChange.mock.calls).toEqual([["full"], ["half"], ["full"], ["closed"]]);
  expect(screen.getByRole("button", { name: "内界 AI" })).toBeVisible();
});

it.each(["backdrop", "back", "escape", "drag"])("closes via %s without modifying the draft", (action) => {
  const create = jest.spyOn(PanResponder, "create");
  const props = mountPanel();
  if (action === "backdrop") fireEvent.press(screen.getByRole("button", { name: "收起 AI" }));
  if (action === "back") fireEvent(screen.getByTestId("cave-ai-modal"), "requestClose");
  if (action === "escape") fireEvent(screen.getByTestId("cave-ai-panel"), "accessibilityEscape");
  if (action === "drag") {
    act(() => create.mock.calls.at(-1)?.[0].onPanResponderRelease?.({} as never, { dy: 35 } as never));
  }
  expect(props.onPanelChange.mock.calls).toEqual([["closed"]]);
  expect(props.onDraftChange).not.toHaveBeenCalled();
});

it.each(["双人空间", "记忆卡片"])("closes before opening %s and never forwards the press event", (name) => {
  const props = mountPanel("full");
  fireEvent.press(screen.getByRole("button", { name }), { nativeEvent: {} });
  const callback = name === "双人空间" ? props.onOpenRooms : props.onOpenMemory;
  expect(props.onPanelChange.mock.calls).toEqual([["closed"]]);
  expect(callback.mock.calls).toEqual([[]]);
  expect(props.onPanelChange.mock.invocationCallOrder[0]).toBeLessThan(callback.mock.invocationCallOrder[0]!);
  expect(props.onSend).not.toHaveBeenCalled();
});

it("opens a cited card with its ID only", () => {
  const props = mountPanel();
  fireEvent.press(screen.getByRole("link", { name: /我的兴趣/ }), { nativeEvent: {} });
  expect(props.onPanelChange.mock.calls).toEqual([["closed"]]);
  expect(props.onOpenMemory.mock.calls).toEqual([["sample"]]);
  expect(props.onSend).not.toHaveBeenCalled();
});
