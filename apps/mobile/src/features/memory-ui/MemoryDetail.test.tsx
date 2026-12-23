import { act, fireEvent, render, screen } from "@testing-library/react-native";

import type { MemoryView } from "../cave-bridge";
import { MemoryDetail } from "./MemoryDetail";

const memory: MemoryView = {
  id: "sample",
  revision: "revision:004/g",
  title: "练习陶艺",
  category: "经历",
  summary: "尝试了拉坯。",
  updatedAt: "2026-10-02T12:00:00Z",
  aiEnabled: true,
  timeline: [
    { id: "a", date: "2026-09-01", text: "报名体验课。" },
    { id: "b", date: "2026-10-02", text: "做了茶杯。" },
  ],
};

function setup() {
  const updateMemory = jest.fn().mockResolvedValue(undefined);
  const deleteMemory = jest.fn().mockResolvedValue(undefined);
  const onBack = jest.fn();
  const props = { memory, updateMemory, deleteMemory, onBack };
  const { rerender, unmount } = render(<MemoryDetail {...props} />);
  return { updateMemory, deleteMemory, onBack, unmount, replace: (next: MemoryView) => {
    rerender(<MemoryDetail {...props} memory={next} />);
  } };
}

const tap = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
const back = () => fireEvent(screen.getByTestId("bottom-sheet-modal"), "requestClose");

test("shows summary and dated timeline, saves only editable fields with the original revision", async () => {
  const { updateMemory, replace, onBack } = setup();
  expect(screen.getByText(memory.title)).toBeVisible();
  expect(screen.getByText(memory.summary)).toBeVisible();
  expect(screen.getByText("2026年9月1日")).toBeVisible();
  expect(screen.getByText("做了茶杯。")).toBeVisible();
  tap("管理");
  fireEvent.changeText(screen.getByLabelText("标题"), "  陶艺课  ");
  fireEvent.changeText(screen.getByLabelText("最新总结"), "练习捏塑。");
  fireEvent.changeText(screen.getByLabelText("时间线 2 · 2026年10月2日"), "做了盘子。");
  fireEvent(screen.getByLabelText("允许 AI 查看"), "valueChange", false);
  expect(updateMemory).not.toHaveBeenCalled();
  tap("保存修改");
  await screen.findByRole("button", { name: "管理" });
  expect(updateMemory).toHaveBeenCalledWith(memory.id, memory.revision, {
    title: "陶艺课",
    summary: "练习捏塑。",
    aiEnabled: false,
    timeline: [memory.timeline[0], { id: "b", date: "2026-10-02", text: "做了盘子。" }],
  });
  const updated = { ...memory, ...updateMemory.mock.calls[0][2], revision: "next" };
  replace(updated);
  expect(screen.getByText("已关闭 AI 查看")).toBeVisible();
  expect(screen.getByText("做了盘子。")).toBeVisible();
  tap("管理");
  fireEvent(screen.getByLabelText("允许 AI 查看"), "valueChange", true);
  tap("保存修改");
  await screen.findByRole("button", { name: "管理" });
  expect(updateMemory).toHaveBeenLastCalledWith(memory.id, "next", expect.objectContaining({ aiEnabled: true }));
  tap("返回");
  expect(onBack).toHaveBeenCalledTimes(1);
});

test("guards blank content and keeps edits through validation, failed save and Android back", async () => {
  const { updateMemory } = setup();
  updateMemory.mockRejectedValueOnce(new Error("hidden diagnostics"));
  tap("管理");
  fireEvent.changeText(screen.getByLabelText("标题"), "   ");
  tap("保存修改");
  expect(screen.getByText(/请填写标题/)).toBeVisible();
  expect(updateMemory).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByLabelText("标题"), "草稿");
  tap("保存修改");
  expect(await screen.findByText(/保存失败/)).toBeVisible();
  expect(screen.queryByText(/hidden diagnostics/)).toBeNull();
  back();
  tap("继续编辑");
  expect(screen.getByLabelText("标题")).toHaveDisplayValue("草稿");
  back();
  tap("放弃修改");
  tap("管理");
  expect(screen.getByLabelText("标题")).toHaveDisplayValue(memory.title);
});

test("a pending save prevents concurrent changes and deletion until it settles", async () => {
  const { updateMemory, deleteMemory } = setup();
  let finish!: () => void;
  updateMemory.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  tap("管理");
  fireEvent(screen.getByRole("switch", { name: "允许 AI 查看" }), "valueChange", false);
  tap("保存修改");
  back();
  expect(screen.getByLabelText("标题")).toHaveProp("editable", false);
  expect(screen.getByRole("switch", { name: "允许 AI 查看" })).toBeDisabled();
  tap("正在保存");
  tap("删除记忆");
  expect(deleteMemory).not.toHaveBeenCalled();
  expect(screen.queryByText("确认删除")).toBeNull();
  expect(updateMemory).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(screen.getByRole("button", { name: "管理" })).toBeVisible();
});

test("does not overwrite a newer revision or delete a card that changed after confirmation opened", () => {
  const { replace, deleteMemory, updateMemory } = setup();
  tap("管理");
  fireEvent.changeText(screen.getByLabelText("标题"), "旧草稿");
  replace({ ...memory, title: "新标题", aiEnabled: false, revision: "remote" });
  expect(screen.queryByText("保存修改")).toBeNull();
  expect(screen.getByText(/已有更新/)).toBeVisible();
  tap("载入最新内容");
  expect(screen.getByLabelText("标题")).toHaveDisplayValue("新标题");
  expect(screen.getByLabelText("允许 AI 查看")).toHaveProp("value", false);
  tap("删除记忆");
  replace({ ...memory, revision: "remote2" });
  expect(screen.queryByText("确认删除")).toBeNull();
  expect(deleteMemory).not.toHaveBeenCalled();
  expect(updateMemory).not.toHaveBeenCalled();
});

test("requires confirmation, handles failure and suppresses duplicate deletion while pending", async () => {
  const { deleteMemory, onBack } = setup();
  let finish!: () => void;
  deleteMemory.mockRejectedValueOnce(new Error("failed")).mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  tap("管理");
  tap("删除记忆");
  tap("取消删除");
  expect(deleteMemory).not.toHaveBeenCalled();
  tap("删除记忆");
  tap("确认删除");
  expect(await screen.findByText(/删除失败/)).toBeVisible();
  expect(onBack).not.toHaveBeenCalled();
  tap("确认删除");
  back();
  expect(screen.getByRole("button", { name: "正在删除" })).toBeDisabled();
  tap("正在删除");
  expect(deleteMemory).toHaveBeenCalledTimes(2);
  expect(deleteMemory).toHaveBeenLastCalledWith(memory.id, memory.revision);
  await act(async () => finish());
  expect(onBack).not.toHaveBeenCalled(); // Navigation belongs to the route, even after a subscription removes this card.
});

test.each([
  ["标题", 120, "标题不能超过 120 个字符。"],
  ["最新总结", 2000, "最新总结不能超过 2000 个字符。"],
  ["时间线 2 · 2026年10月2日", 1000, "时间线第 2 条内容不能超过 1000 个字符。"],
] as const)("rejects oversized %s without truncating and accepts the exact limit", async (label, max, message) => {
  const { updateMemory } = setup();
  tap("管理");
  const text = "练".repeat(max);
  fireEvent.changeText(screen.getByLabelText(label), text + "习");
  tap("保存修改");
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.getByLabelText(label)).toHaveDisplayValue(text + "习");
  expect(updateMemory).not.toHaveBeenCalled();
  fireEvent.changeText(screen.getByLabelText(label), text);
  tap("保存修改");
  await screen.findByRole("button", { name: "管理" });
  expect(updateMemory).toHaveBeenCalledTimes(1);
});

const local = { ...memory, revision: "local/1", title: "本地标题", aiEnabled: false };
const current = { ...memory, revision: "remote/3", title: "同步标题", summary: "同步内容",
  timeline: [{ id: "c", date: "2026-09-12", text: "同步记录" }] };

function conflictSetup(localCard = local, currentCard = current, allowDiscard = true) {
  const discardConflict = jest.fn().mockResolvedValue(undefined);
  const updateMemory = jest.fn().mockResolvedValue(undefined);
  const props = { memory, onBack: jest.fn(), deleteMemory: jest.fn(), updateMemory,
    discardConflict: allowDiscard ? discardConflict : undefined };
  const { rerender } = render(<MemoryDetail {...props} conflicts={[{ local: localCard, current: currentCard }]} />);
  return { discardConflict, updateMemory, replace: (conflicts: { local: MemoryView; current: MemoryView }[]) => {
    rerender(<MemoryDetail {...props} conflicts={conflicts} />);
  } };
}

test("shows only matching versions and starts manual edits from the current data with AI disabled", async () => {
  const { discardConflict, updateMemory } = conflictSetup();
  expect(screen.queryByText(local.title)).toBeNull();
  tap("对比两个版本");
  expect(screen.getByText(local.title)).toBeVisible();
  expect(screen.getByText("同步版")).toBeVisible();
  expect(screen.getByText(/报名体验课/)).toBeVisible();
  tap("手动编辑同步版");
  expect(screen.getByLabelText("标题")).toHaveDisplayValue(current.title);
  expect(screen.getByLabelText("最新总结")).toHaveDisplayValue(current.summary);
  expect(screen.getByLabelText("允许 AI 查看")).toHaveProp("value", false);
  fireEvent.changeText(screen.getByLabelText("标题"), "手动合并");
  tap("保存修改");
  await screen.findByRole("button", { name: "管理" });
  expect(updateMemory).toHaveBeenCalledWith(current.id, current.revision, {
    title: "手动合并", summary: current.summary, timeline: current.timeline, aiEnabled: false,
  });
  expect(discardConflict).not.toHaveBeenCalled();
});

test("ordinary management respects remote revocation even without the optional discard operation", () => {
  conflictSetup({ ...local, aiEnabled: true }, { ...current, aiEnabled: false }, false);
  tap("对比两个版本");
  expect(screen.queryByText("保留同步版")).toBeNull();
  tap("管理");
  expect(screen.getByLabelText("标题")).toHaveDisplayValue(current.title);
  expect(screen.getByLabelText("允许 AI 查看")).toHaveProp("value", false);
});

test("requires separate consent for restored access, handles a failure and ignores double submission", async () => {
  const { discardConflict, updateMemory } = conflictSetup();
  let finish!: () => void;
  discardConflict.mockRejectedValueOnce(new Error("hidden failure"))
    .mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  tap("对比两个版本");
  tap("保留同步版");
  expect(screen.getByRole("button", { name: "确认保留同步版" })).toBeDisabled();
  tap("确认保留同步版");
  expect(discardConflict).not.toHaveBeenCalled();
  fireEvent(screen.getByLabelText("重新允许 AI 查看"), "valueChange", true);
  tap("取消");
  tap("保留同步版");
  expect(screen.getByLabelText("重新允许 AI 查看")).toHaveProp("value", false);
  fireEvent(screen.getByLabelText("重新允许 AI 查看"), "valueChange", true);
  tap("确认保留同步版");
  expect(await screen.findByText(/未能保留同步版/)).toBeVisible();
  tap("确认保留同步版");
  tap("正在保留同步版");
  expect(discardConflict).toHaveBeenCalledTimes(2);
  expect(discardConflict).toHaveBeenLastCalledWith(current.id, current.revision);
  await act(async () => finish());
  expect(updateMemory).not.toHaveBeenCalled();
});

test("resets confirmation, access consent and drafts after a version change or conflict removal", () => {
  const { replace, discardConflict, updateMemory } = conflictSetup();
  tap("对比两个版本");
  tap("保留同步版");
  fireEvent(screen.getByLabelText("重新允许 AI 查看"), "valueChange", true);
  replace([{ local, current: { ...current, revision: "new" } }]);
  expect(screen.queryByText("确认保留同步版")).toBeNull();
  tap("对比两个版本");
  tap("保留同步版");
  expect(screen.getByLabelText("重新允许 AI 查看")).toHaveProp("value", false);
  replace([]);
  expect(screen.queryByText("确认保留同步版")).toBeNull();
  replace([{ local, current }]);
  tap("管理");
  fireEvent.changeText(screen.getByLabelText("标题"), "草稿");
  replace([{ local: { ...local, revision: "other" }, current }]);
  expect(screen.queryByText("保存修改")).toBeNull();
  expect(discardConflict).not.toHaveBeenCalled();
  expect(updateMemory).not.toHaveBeenCalled();
});

test("a delayed deletion result cannot navigate after an account switch unmounts the detail", async () => {
  const { deleteMemory, onBack, unmount } = setup();
  let finish!: () => void;
  deleteMemory.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  tap("管理");
  tap("删除记忆");
  tap("确认删除");
  unmount();
  await act(async () => finish());
  expect(onBack).not.toHaveBeenCalled();
});
