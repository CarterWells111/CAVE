import { fireEvent, render, screen } from "@testing-library/react-native";

import type { OverlayProps } from "../cave-bridge";
import { CaveChat } from "./CaveChat";
import { CaveQuota } from "./CaveQuota";

function props(overrides: Partial<OverlayProps> = {}): OverlayProps {
  return {
    panel: "half", onPanelChange: jest.fn(), greeting: null, onDismissGreeting: jest.fn(),
    messages: [], suggestions: [], draft: "", onDraftChange: jest.fn(), onSend: jest.fn(),
    busy: false, error: null, remaining: 7, onRetry: jest.fn(), onOpenRooms: jest.fn(),
    onOpenMemory: jest.fn(), ...overrides,
  };
}

const input = () => screen.getByLabelText("发给内界 AI 的消息");
const send = () => screen.getByLabelText("发送");

test.each([
  [-1, 0], [0, 0], [1, 2], [25, 50], [50, 100], [51, 100],
])("quota renders %i remaining as a bounded percentage, including for screen readers", (remaining, percent) => {
  render(<CaveQuota remaining={remaining} />);
  const quota = screen.getByText(`今日剩余 ${percent}%`);
  expect(quota).toBeVisible();
  expect(quota).toHaveAccessibleName(`今日对话额度剩余百分之${percent}`);
  expect(screen.queryByText(/次/)).toBeNull();
});

test.each([null, NaN])("unknown quota (%s) does not announce an invented percentage", remaining => {
  render(<CaveQuota remaining={remaining} />);
  expect(screen.getByText("今日额度待确认")).toHaveAccessibleName("今日对话额度待确认");
  expect(screen.queryByText(/%|次/)).toBeNull();
});

test("focus expands the sheet without replacing the input or folding on blur", () => {
  const model = props();
  const view = render(<CaveChat {...model} />);
  const original = input();
  expect(original).toHaveProp("multiline", true);
  fireEvent(original, "focus");
  expect(model.onPanelChange).toHaveBeenCalledWith("full");
  for (const text of ["n", "你", "你好\n  在吗？ "]) {
    fireEvent.changeText(original, text);
    expect(model.onDraftChange).toHaveBeenLastCalledWith(text);
    view.rerender(<CaveChat {...model} panel="full" draft={text} />);
    expect(input()).toBe(original);
    expect(input()).toHaveProp("value", text);
  }
  fireEvent(original, "blur");
  expect(model.onPanelChange).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByLabelText("收起"));
  expect(model.onPanelChange).toHaveBeenLastCalledWith("closed");
});

test("suggestions edit the draft only, sending trims edges and ignores a rapid second press", () => {
  const model = props({
    messages: [{ id: "reply", role: "assistant", text: "我们可以一起梳理。" }],
    suggestions: ["从哪里开始？"],
  });
  const view = render(<CaveChat {...model} />);
  fireEvent.press(screen.getByText("从哪里开始？"));
  expect(model.onDraftChange).toHaveBeenCalledWith("从哪里开始？", "suggestion");
  expect(model.onSend).not.toHaveBeenCalled();
  view.rerender(<CaveChat {...model} draft={"  你好\n  从哪里开始？  "} />);
  fireEvent.press(send());
  fireEvent.press(send());
  expect(model.onSend).toHaveBeenCalledTimes(1);
  expect(model.onSend).toHaveBeenCalledWith("你好\n  从哪里开始？");
  expect(screen.getByText("今日剩余 14%")).toBeVisible();
  expect(model.onDraftChange).toHaveBeenCalledTimes(1);
});

test("an already processed or revoked request cannot be submitted again from the error notice", () => {
  const model = props({ error: "请求已处理", retryable: false });
  render(<CaveChat {...model} />);
  expect(screen.getByText("请求已处理")).toBeVisible();
  expect(screen.queryByText("重试")).toBeNull();
});

test("blank, pending and exhausted states prevent submissions and stale retries", () => {
  const model = props({ draft: "  \n " });
  const view = render(<CaveChat {...model} />);
  expect(send()).toBeDisabled();
  fireEvent.press(send());
  view.rerender(<CaveChat {...model} draft="你好" busy error="稍后再试" />);
  expect(screen.getByText("正在输入…")).toBeVisible();
  expect(screen.queryByText("重试")).toBeNull();
  fireEvent.press(send());
  view.rerender(<CaveChat {...model} draft="你好" remaining={0} error="稍后再试" />);
  expect(screen.getByText("今日剩余 0%")).toBeVisible();
  expect(screen.queryByText("重试")).toBeNull();
  expect(send()).toBeDisabled();
  fireEvent.press(send());
  expect(model.onSend).not.toHaveBeenCalled();
});

test.each([0, 7])("retries a local save in place with %i remaining, without sending the draft", remaining => {
  const model = props({
    remaining, draft: "未发送的草稿", error: "本机保存失败", retryable: true,
    localSaveRetry: true, onNewConversation: jest.fn(),
  });
  render(<CaveChat {...model} />);
  if (remaining === 0) {
    expect(send()).toBeDisabled();
    fireEvent.press(send());
  }
  const retry = screen.getByRole("button", { name: "重试本机保存" });
  fireEvent.press(retry, { nativeEvent: {} });
  fireEvent.press(retry, { nativeEvent: {} });
  expect(model.onRetry).toHaveBeenCalledTimes(1);
  expect(model.onRetry).toHaveBeenCalledWith();
  expect(model.onSend).not.toHaveBeenCalled();
  expect(model.onNewConversation).not.toHaveBeenCalled();
  expect(model.onPanelChange).not.toHaveBeenCalled();
  expect(model.onDraftChange).not.toHaveBeenCalled();
  expect(input()).toHaveProp("value", model.draft);
});

test.each([
  {}, { localSaveRetry: false }, { localSaveRetry: true, busy: true },
  { localSaveRetry: true, retryable: false }, { localSaveRetry: true, error: null },
])("zero quota permits only eligible local save retries with %p", overrides => {
  const model = props({ remaining: 0, draft: "继续写", error: "保存失败", retryable: true, ...overrides });
  render(<CaveChat {...model} />);
  expect(screen.queryByRole("button", { name: /重试/ })).toBeNull();
  expect(send()).toBeDisabled();
});

test("retry delegates without sending the draft or inventing an unknown quota", () => {
  const model = props({ draft: "还在编辑", remaining: null, error: "连接中断" });
  render(<CaveChat {...model} />);
  expect(screen.getByText("今日额度待确认")).toBeVisible();
  expect(screen.getByText("连接中断")).toBeVisible();
  fireEvent.press(screen.getByText("重试"));
  expect(model.onRetry).toHaveBeenCalledTimes(1);
  expect(model.onSend).not.toHaveBeenCalled();
  expect(input()).toHaveProp("value", "还在编辑");
});

test("created and referenced cards open by id and disappear when the host removes links", () => {
  const model = props({ messages: [
    { id: "question", role: "user", text: "怎么表达？" },
    { id: "reply", role: "assistant", text: "可以先想想你的感受。", links: [
      { id: "first", kind: "created", title: "表达感受" },
      { id: "second", kind: "reference", title: "练习" },
    ] },
  ] });
  const view = render(<CaveChat {...model} />);
  expect(screen.getByText("怎么表达？")).toBeVisible();
  expect(screen.getByText("可以先想想你的感受。")).toBeVisible();
  fireEvent.press(screen.getByRole("link", { name: /新建记忆 · 表达感受/ }));
  fireEvent.press(screen.getByRole("link", { name: /参考记忆 · 练习/ }));
  expect(model.onOpenMemory).toHaveBeenNthCalledWith(1, "first");
  expect(model.onOpenMemory).toHaveBeenNthCalledWith(2, "second");
  view.rerender(<CaveChat {...model} messages={model.messages.map(line => ({ ...line, links: [] }))} />);
  expect(screen.queryByRole("link")).toBeNull();
});
