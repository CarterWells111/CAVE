import { fireEvent, render, screen } from "@testing-library/react-native";
import { FlatList } from "react-native";

import type { OverlayProps } from "../cave-bridge";
import { CaveChat } from "./CaveChat";

const prompts = ["一", "二", "三"].map(n => n + "我想再想一想".repeat(7) + "，可以吗？");

function model(): OverlayProps {
  return {
    panel: "half", onPanelChange: jest.fn(), greeting: null, onDismissGreeting: jest.fn(),
    messages: [{ id: "reply", role: "assistant", text: "可以慢慢来。" }], suggestions: prompts,
    draft: "", onDraftChange: jest.fn(), onSend: jest.fn(), busy: false, error: null,
    remaining: 10, onRetry: jest.fn(), onOpenRooms: jest.fn(), onOpenMemory: jest.fn(),
  };
}

test("each long suggestion wraps in its own full-width touch target and remains editable", () => {
  const props = model();
  const view = render(<CaveChat {...props} />);
  for (const text of prompts) {
    const button = screen.getByRole("button", { name: text });
    expect(button).toHaveStyle({ alignSelf: "stretch", minHeight: 44 });
    expect(screen.getByText(text).props.numberOfLines).toBeUndefined();
    fireEvent.press(button);
    expect(props.onDraftChange).toHaveBeenLastCalledWith(text);
    view.rerender(<CaveChat {...props} draft={text} />);
    fireEvent.changeText(screen.getByDisplayValue(text), text + "好");
    expect(props.onDraftChange).toHaveBeenLastCalledWith(text + "好");
  }
  expect(props.onSend).not.toHaveBeenCalled();
});

test("loading, errors and exhaustion hide stale prompts and the next turn replaces all three", () => {
  const props = model();
  const view = render(<CaveChat {...props} />);
  for (const state of [{ busy: true }, { error: "连接中断" }, { remaining: 0 }, { suggestions: [] }]) {
    view.rerender(<CaveChat {...props} {...state} />);
    expect(screen.queryByTestId("cave-suggestions")).toBeNull();
  }
  const next = ["我想聊一聊", "能再说一点吗？", "我该从哪里开始？"];
  view.rerender(<CaveChat {...props} suggestions={next} />);
  for (const text of prompts) expect(screen.queryByText(text)).toBeNull();
  for (const text of next) expect(screen.getByRole("button", { name: text })).toBeVisible();
});

test("a small viewport keeps the reply visible and a new conversation resets only the list", () => {
  const scroll = jest.spyOn(FlatList.prototype, "scrollToOffset").mockImplementation(() => {});
  try {
    const props = model();
    const view = render(<CaveChat {...props} />);
    const input = screen.getByLabelText("发给内界 AI 的消息");
    const original = screen.getByLabelText("当前对话");
    const layout = (height: number) => ({ nativeEvent: { layout: { width: 320, height } } });
    fireEvent(original, "layout", layout(150));
    fireEvent(screen.getByTestId("cave-suggestions"), "layout", layout(300));
    fireEvent(original, "contentSizeChange", 320, 700);
    expect(scroll).toHaveBeenLastCalledWith({ animated: false, offset: 300 });
    fireEvent.scroll(original, { nativeEvent: {
      contentOffset: { x: 0, y: 50 }, contentSize: { width: 320, height: 700 },
      layoutMeasurement: { width: 320, height: 150 },
    } });
    scroll.mockClear();
    fireEvent(original, "contentSizeChange", 320, 740);
    expect(scroll).not.toHaveBeenCalled();

    view.rerender(<CaveChat {...props} conversationRevision={1} messages={[]} suggestions={[]} />);
    const current = screen.getByLabelText("当前对话");
    expect(current).not.toBe(original);
    expect(screen.getByLabelText("发给内界 AI 的消息")).toBe(input);
    expect(screen.queryByTestId("cave-suggestions")).toBeNull();
    expect(screen.queryByText("可以慢慢来。")).toBeNull();
    fireEvent(current, "layout", layout(150));
    fireEvent(current, "contentSizeChange", 320, 50);
    expect(scroll).toHaveBeenLastCalledWith({ animated: false, offset: 0 });
    expect(props.onPanelChange).not.toHaveBeenCalled();
  } finally {
    scroll.mockRestore();
  }
});
