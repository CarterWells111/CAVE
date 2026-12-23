import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Alert, DeviceEventEmitter, Keyboard, PanResponder } from "react-native";

import type { OverlayProps, PanelSize } from "../cave-bridge";
import { CaveAiOverlay } from "./index";

function panelProps(initial: PanelSize = "half") {
  return {
    panel: initial, onPanelChange: jest.fn(), greeting: null, onDismissGreeting: jest.fn(),
    messages: [{
      id: "a", role: "assistant", text: "你好",
      links: [{ id: "sample", kind: "reference", title: "我的兴趣" }],
    }], suggestions: [],
    draft: "暂存的草稿", onDraftChange: jest.fn(), onSend: jest.fn(), busy: false,
    error: null, remaining: 50, onRetry: jest.fn(), onOpenRooms: jest.fn(), onOpenMemory: jest.fn(),
  } satisfies OverlayProps;
}

function mountPanel(initial: PanelSize = "half") {
  const props = panelProps(initial);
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

it.each([
  { panel: "half", remaining: 0, busy: false, error: "今天的次数已用完" },
  { panel: "full", remaining: null, busy: false, error: "网络连接失败" },
  { panel: "half", remaining: 1, busy: true, error: null },
] as const)("provides local emergency guidance even when chat is unavailable ($panel, $remaining)", state => {
  const props = { ...panelProps(), ...state };
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  render(<CaveAiOverlay {...props} />);
  const help = screen.getByRole("button", { name: "紧急求助" });
  expect(help).toBeEnabled();
  fireEvent.press(help);
  expect(alert).toHaveBeenCalledWith("紧急求助", expect.stringContaining("当地紧急服务"), expect.any(Array));
  expect(alert.mock.calls[0]?.[1]).not.toContain(props.draft);
  expect(props.onSend).not.toHaveBeenCalled();
  expect(props.onRetry).not.toHaveBeenCalled();
  expect(props.onDraftChange).not.toHaveBeenCalled();
  expect(props.onPanelChange).not.toHaveBeenCalled();
});

it.each(["half", "full"] as const)("keeps icon-only shortcuts before the handle and new chat after it in %s", panel => {
  const props = { ...panelProps(panel), draft: "", onNewConversation: jest.fn() };
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  render(<CaveAiOverlay {...props} />);
  const handle = panel === "half" ? "展开全屏" : "返回半屏";
  const labels = screen.getAllByRole("button").map(button => button.props.accessibilityLabel);
  expect(labels.slice(labels.indexOf("双人空间"), labels.indexOf("开启新会话") + 1))
    .toEqual(["双人空间", "记忆卡片", handle, "开启新会话"]);
  for (const name of ["双人空间", "记忆卡片", "开启新会话"]) {
    expect(screen.queryByText(name)).toBeNull();
    expect(screen.getByRole("button", { name })).toHaveStyle({ minHeight: 44, minWidth: 44 });
  }
  const input = screen.getByLabelText("发给内界 AI 的消息");
  fireEvent.press(screen.getByRole("button", { name: "开启新会话" }), { nativeEvent: {} });
  expect(alert).not.toHaveBeenCalled();
  expect(props.onNewConversation.mock.calls).toEqual([[]]);
  expect(screen.getByLabelText("发给内界 AI 的消息")).toBe(input);
  expect(props.onPanelChange).not.toHaveBeenCalled();
  expect(props.onSend).not.toHaveBeenCalled();
});

it("keeps an unsent draft unless the user confirms starting a new chat", () => {
  const props = { ...panelProps(), onNewConversation: jest.fn() };
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  const { rerender } = render(<CaveAiOverlay {...props} />);
  const button = screen.getByRole("button", { name: "开启新会话" });
  fireEvent.press(button);
  expect(alert.mock.calls[0]?.[1]).toContain("草稿");
  expect(alert.mock.calls[0]?.[2]?.[0]?.style).toBe("cancel");
  act(() => { alert.mock.calls[0]?.[2]?.[0]?.onPress?.(); });
  expect(screen.getByDisplayValue(props.draft)).toBeVisible();
  expect(props.onNewConversation).not.toHaveBeenCalled();
  fireEvent.press(button);
  const latest = jest.fn();
  rerender(<CaveAiOverlay {...props} onNewConversation={latest} />);
  act(() => { alert.mock.calls[1]?.[2]?.find(item => item.style === "destructive")?.onPress?.(); });
  expect(props.onNewConversation).not.toHaveBeenCalled();
  expect(latest.mock.calls).toEqual([[]]);
  expect(props.onDraftChange).not.toHaveBeenCalled();
  expect(props.onPanelChange).not.toHaveBeenCalled();
  expect(props.onSend).not.toHaveBeenCalled();
});

it("rejects stale draft confirmations, unavailable actions and busy conversations", () => {
  const props = panelProps();
  const onNewConversation = jest.fn();
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  const { rerender } = render(<CaveAiOverlay {...props} />);
  const button = () => screen.getByRole("button", { name: "开启新会话" });
  expect(button()).toBeDisabled();
  rerender(<CaveAiOverlay {...props} onNewConversation={onNewConversation} />);
  fireEvent.press(button());
  expect(alert).toHaveBeenCalledTimes(1);
  rerender(<CaveAiOverlay {...props} draft="另一条草稿" onNewConversation={onNewConversation} />);
  act(() => { alert.mock.calls[0]?.[2]?.[1]?.onPress?.(); });
  expect(onNewConversation).not.toHaveBeenCalled();
  rerender(<CaveAiOverlay {...props} busy onNewConversation={onNewConversation} />);
  expect(button()).toBeDisabled();
  fireEvent.press(button());
  expect(alert).toHaveBeenCalledTimes(1);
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

it.each(["half", "full"] as const)("anchors %s through repeated memory returns and ignores foreign keyboard events", async panel => {
  const props = panelProps(panel);
  const { rerender } = render(<CaveAiOverlay {...props} />);
  const dismiss = jest.spyOn(Keyboard, "dismiss");
  const keyboard = { endCoordinates: { screenY: 420, height: 380 }, duration: 0 };
  for (const name of ["记忆卡片", /我的兴趣/]) {
    if (panel === "full") fireEvent(screen.getByDisplayValue(props.draft), "focus");
    fireEvent.press(screen.getByRole(typeof name === "string" ? "button" : "link", { name }));
    expect(dismiss).toHaveBeenCalled();
    expect(props.onPanelChange).toHaveBeenLastCalledWith("closed");
    rerender(<CaveAiOverlay {...props} panel="closed" />);
    rerender(<CaveAiOverlay {...props} />);
    const body = screen.getByTestId("cave-ai-keyboard");
    fireEvent(body, "layout", { persist: () => {}, nativeEvent: { layout: { y: 80, height: panel === "full" ? 700 : 380 } } });
    await act(async () => {
      DeviceEventEmitter.emit("keyboardWillShow", keyboard);
    });
    expect(body).toHaveStyle({ flex: 1, paddingBottom: 0 });
    expect(screen.getByTestId("cave-ai-panel")).toHaveStyle({ height: panel === "full" ? "100%" : "60%" });
    const { edges } = screen.getByTestId("cave-ai-safe-area").props;
    expect(edges.bottom).toBe("additive");
    expect(edges.top).toBe(panel === "full" ? "additive" : "off");
    act(() => { DeviceEventEmitter.emit("keyboardWillHide"); });
    if (panel === "full") {
      const input = screen.getByDisplayValue(props.draft);
      fireEvent(input, "focus");
      await act(async () => { DeviceEventEmitter.emit("keyboardWillShow", keyboard); });
      expect(body).toHaveStyle({ paddingBottom: 360 });
      fireEvent(input, "blur");
      expect(body).toHaveStyle({ paddingBottom: 0 });
    }
  }
  expect(props.onOpenMemory.mock.calls).toEqual([[], ["sample"]]);
});
