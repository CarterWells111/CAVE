import { act, fireEvent, render, screen } from "@testing-library/react-native";

import type { OverlayProps } from "../cave-bridge";
import { CaveAiOverlay } from "./index";

function model() {
  return {
    panel: "full", onPanelChange: jest.fn(), greeting: null, onDismissGreeting: jest.fn(),
    messages: [], suggestions: [], draft: "新问题", onDraftChange: jest.fn(), onSend: jest.fn(),
    busy: false, error: null, remaining: 8, onRetry: jest.fn(), onOpenRooms: jest.fn(), onOpenMemory: jest.fn(),
  } satisfies OverlayProps;
}

test("retry strips native events and shares a short double-tap guard with send", () => {
  jest.useFakeTimers();
  try {
    const props = model();
    render(<CaveAiOverlay {...props} error="请求中断" />);
    const retry = screen.getByRole("button", { name: "重试" });
    const send = screen.getByRole("button", { name: "发送" });
    fireEvent.press(retry, { nativeEvent: {} });
    fireEvent.press(retry, { nativeEvent: {} });
    fireEvent.press(send);
    expect(props.onRetry.mock.calls).toEqual([[]]);
    expect(props.onSend).not.toHaveBeenCalled();

    act(() => { jest.advanceTimersByTime(300); });
    fireEvent.press(send);
    fireEvent.press(retry);
    expect(props.onSend.mock.calls).toEqual([["新问题"]]);
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

test("controlled draft edits do not rebuild suggestions or read visible messages again", () => {
  const readText = jest.fn(() => "你好");
  const props = {
    ...model(), suggestions: ["继续聊聊"],
    messages: [{ id: "answer", role: "assistant", get text() { return readText(); } }],
  } satisfies OverlayProps;
  const renderSuggestions = jest.spyOn(props.suggestions, "map");
  const view = render(<CaveAiOverlay {...props} />);
  expect(readText).toHaveBeenCalled();
  expect(renderSuggestions).toHaveBeenCalled();
  readText.mockClear();
  renderSuggestions.mockClear();
  view.rerender(<CaveAiOverlay {...props} draft="新问题。" />);
  expect(screen.getByDisplayValue("新问题。")).toBeVisible();
  expect(readText).not.toHaveBeenCalled();
  expect(renderSuggestions).not.toHaveBeenCalled();
});
