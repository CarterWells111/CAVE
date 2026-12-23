import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { Alert, FlatList, TextInput } from "react-native";

import type { OverlayProps } from "../cave-bridge";
import { CaveLogo } from "./CaveLauncher";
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

afterEach(() => { jest.restoreAllMocks(); });

test.each([1, 2, 3])("%i long suggestions wrap in editable full-width touch targets", count => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  const props = { ...model(), suggestions: prompts.slice(0, count) };
  const view = render(<CaveChat {...props} />);
  for (const text of prompts.slice(count)) expect(screen.queryByText(text)).toBeNull();
  for (const text of props.suggestions) {
    const button = screen.getByRole("button", { name: text });
    expect(button).toHaveStyle({ alignSelf: "stretch", minHeight: 44 });
    expect(screen.getByText(text).props.numberOfLines).toBeUndefined();
    fireEvent.press(button);
    expect(props.onDraftChange).toHaveBeenLastCalledWith(text, "suggestion");
    view.rerender(<CaveChat {...props} draft={text} />);
    fireEvent.changeText(screen.getByDisplayValue(text), text + "好");
    expect(props.onDraftChange).toHaveBeenLastCalledWith(text + "好");
    view.rerender(<CaveChat {...props} />);
  }
  expect(alert).not.toHaveBeenCalled();
  expect(props.onSend).not.toHaveBeenCalled();
});

function pendingReplacement() {
  const props = { ...model(), draft: "我的未发草稿" };
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  const view = render(<CaveChat {...props} />);
  const press = (index = 0) => {
    fireEvent.press(screen.getByRole("button", { name: prompts[index]! }));
    const buttons = alert.mock.calls.at(-1)?.[2];
    const replace = buttons?.find(button => button.style === "destructive");
    expect(replace?.text).toBe("替换草稿");
    expect(replace?.onPress).toEqual(expect.any(Function));
    return () => act(() => { replace?.onPress?.(); });
  };
  return { props, view, alert, press, confirm: press() };
}

test("cancel preserves the draft, confirmation replaces it only once and leaves it editable", () => {
  const { props, view, alert, press, confirm: cancelled } = pendingReplacement();
  const focus = screen.UNSAFE_getByType(TextInput).instance.focus;
  focus.mockClear();
  expect(alert.mock.calls[0]?.[0]).toContain("替换草稿");
  const cancel = alert.mock.calls[0]?.[2]?.find(button => button.style === "cancel");
  expect(cancel?.text).toBe("取消");
  act(() => { cancel?.onPress?.(); });
  cancelled();
  expect(screen.getByDisplayValue(props.draft)).toBeVisible();
  expect(props.onDraftChange).not.toHaveBeenCalled();
  expect(focus).not.toHaveBeenCalled();
  const confirm = press(1);
  confirm();
  confirm();
  expect(props.onDraftChange).toHaveBeenCalledTimes(1);
  expect(props.onDraftChange).toHaveBeenCalledWith(prompts[1], "suggestion");
  view.rerender(<CaveChat {...props} draft={prompts[1]!} />);
  expect(focus).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByRole("button", { name: prompts[1]! }));
  expect(focus).toHaveBeenCalledTimes(2);
  expect(alert).toHaveBeenCalledTimes(2);
  expect(props.onDraftChange).toHaveBeenCalledTimes(1);
  expect(props.onSend).not.toHaveBeenCalled();
});

test.each([
  { draft: "新草稿" }, { conversationRevision: 1 }, { onDraftChange: jest.fn() },
  { suggestions: ["下一轮"] }, { busy: true }, { error: "请求失败" }, { remaining: 0 },
])("a late confirmation cannot overwrite a draft after %p", change => {
  const { props, view, confirm } = pendingReplacement();
  const next = { ...props, ...change };
  view.rerender(<CaveChat {...next} />);
  confirm();
  expect(props.onDraftChange).not.toHaveBeenCalled();
  expect(next.onDraftChange).not.toHaveBeenCalled();
  expect(props.onSend).not.toHaveBeenCalled();
});

test("another selection or closing the panel invalidates pending replacements", () => {
  const { props, view, press, confirm } = pendingReplacement();
  const newer = press(1);
  confirm();
  view.unmount();
  newer();
  expect(props.onDraftChange).not.toHaveBeenCalled();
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

test("the local opening ignores old suggestions and only fills editable drafts", () => {
  const props = { ...model(), messages: [] };
  const view = render(<CaveChat {...props} openingReady={false} />);
  expect(screen.queryByTestId("cave-opening")).toBeNull();
  view.rerender(<CaveChat {...props} openingReady />);
  const opening = within(screen.getByTestId("cave-opening"));
  expect(opening.getByText("内界 AI")).toBeVisible();
  expect(screen.UNSAFE_getByType(CaveLogo)).toBeTruthy();
  for (const text of prompts) expect(screen.queryByText(text)).toBeNull();
  const choices = opening.getAllByRole("button");
  expect(choices).toHaveLength(3);
  for (const button of choices) {
    const text = button.props.accessibilityLabel;
    expect(text).toMatch(/^我/);
    fireEvent.press(button);
    expect(props.onDraftChange).toHaveBeenLastCalledWith(text, "suggestion");
  }
  expect(props.onSend).not.toHaveBeenCalled();
  view.rerender(<CaveChat {...model()} suggestions={[]} />);
  expect(screen.queryByTestId("cave-opening")).toBeNull();
  expect(screen.queryByTestId("cave-suggestions")).toBeNull();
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

    view.rerender(<CaveChat {...props} conversationRevision={1} openingReady messages={[]} suggestions={[]} />);
    const current = screen.getByLabelText("当前对话");
    expect(current).not.toBe(original);
    expect(screen.getByLabelText("发给内界 AI 的消息")).toBe(input);
    expect(screen.queryByTestId("cave-suggestions")).toBeNull();
    expect(screen.queryByText("可以慢慢来。")).toBeNull();
    fireEvent(current, "layout", layout(150));
    fireEvent(current, "contentSizeChange", 320, 300);
    expect(scroll).toHaveBeenLastCalledWith({ animated: false, offset: 0 });
    expect(props.onPanelChange).not.toHaveBeenCalled();
  } finally {
    scroll.mockRestore();
  }
});
