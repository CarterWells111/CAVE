import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";

import { darkTheme as theme } from "../../../../core/design/theme";
import { PrefaceStatement } from "./preface-statement";

const letter = [
  "想靠近，又想慢一点，这两种感受可以同时存在。",
  "身体的反应不等于同意。无论走到哪一步，妳都可以停下、拒绝，或改变主意。",
  "我们做内界，是想给妳一个先听听自己的地方。愿妳在这里找到自己的话，再决定要不要说给谁听。",
];

test.each(["你", "妳"] as const)("shows a standalone letter with the saved %s and two disclosures", address => {
  render(<PrefaceStatement actionLabel="我已了解" onConfirm={jest.fn()} address={address} />);
  expect(screen.getByRole("header", { name: "内界声明" })).toBeTruthy();
  expect(screen.getByText(`写给${address}`)).toBeTruthy();
  for (const paragraph of letter) {
    const text = screen.getByText(paragraph.replaceAll("妳", address));
    expect(text).toHaveProp("selectable", true);
    expect(text).toHaveStyle({ ...theme.typography.body, color: theme.color.text });
  }
  expect(screen.getByText(/不能替代专业医疗或紧急支持/u)).toBeTruthy();
  expect(screen.getByText(`AI 会自动把值得记住的对话内容整理成卡片。${address}可以编辑、删除，或逐张关闭 AI 访问。`)).toBeTruthy();
  expect(screen.queryByTestId("bottom-sheet-modal")).toBeNull();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "我已了解" })).toBeTruthy();
  expect(screen.queryByText(/跳过|跳到声明|关闭声明|登录后保存/u)).toBeNull();
});

test("keeps the letter visible after failure, suppresses details and locks retry while saving", async () => {
  let resolve!: () => void;
  const retry = new Promise<void>(done => { resolve = done; });
  const onConfirm = jest.fn()
    .mockRejectedValueOnce(new Error("private persistence detail"))
    .mockImplementationOnce(() => retry);
  render(<PrefaceStatement actionLabel="我已了解" onConfirm={onConfirm} address="你" />);
  const button = screen.getByRole("button", { name: "我已了解" });
  const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
  try {
    fireEvent.press(button);
    expect(await screen.findByRole("button", { name: "保存失败，点此重试" })).toBe(button);
    expect(announce).toHaveBeenCalledWith("保存失败，点此重试");
  } finally {
    announce.mockRestore();
  }
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.getByText("保存失败，点此重试")).toBeTruthy();
  expect(screen.queryByText("private persistence detail")).toBeNull();
  expect(screen.getByRole("header", { name: "内界声明" })).toBeTruthy();

  fireEvent.press(screen.getByRole("button", { name: "保存失败，点此重试" }));
  const loading = screen.getByRole("button", { name: "正在进入旅程…" });
  expect(loading).toHaveProp("accessibilityState", expect.objectContaining({ busy: true, disabled: true }));
  fireEvent.press(loading);
  expect(onConfirm).toHaveBeenCalledTimes(2);
  await act(async () => resolve());
  await waitFor(() => expect(screen.getByRole("button", { name: "我已了解" })).not.toBeDisabled());
});
