import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";

import type { MemoryView } from "../cave-bridge";
import { MemoryList, type MemoryFilters } from "./MemoryList";
import { formatMemoryDate } from "./MemoryListDate";

const base: MemoryView = {
  id: "book", category: "关于我", title: "读书计划", summary: "每天读一章",
  updatedAt: "2026-01-02T08:00:00+08:00", revision: "a", aiEnabled: true, timeline: [],
};
const memories = Object.freeze([
  base,
  {
    ...base, id: "weekend", category: "经历", title: "周末活动", aiEnabled: false,
    summary: "加入 Book Club", updatedAt: "2026-01-02T01:00:00Z",
    timeline: [
      { id: "start", date: "2025-12-30", text: "先试听" },
      { id: "change", date: "2026-01-01", text: "早".repeat(60) + "读书计划[1]改到周日" },
    ],
  },
]);
const actions = { onBack: jest.fn(), onSelect: jest.fn(), onHistory: jest.fn() };

test("orders by instant, shows all seven categories, and routes card, history and back separately", () => {
  render(<MemoryList memories={memories} {...actions} />);
  expect(screen.getAllByRole("radio").map(item => item.props.accessibilityLabel))
    .toEqual(["全部", "关于我", "身体与感受", "关系", "边界与偏好", "经历", "情绪与成长"]);
  const cards = screen.getAllByRole("button", { name: /^打开记忆/ });
  expect(cards.map(card => card.props.accessibilityLabel)).toEqual([
    expect.stringMatching(/周末活动.*已关闭 AI 查看/), expect.stringContaining("读书计划"),
  ]);
  fireEvent.press(screen.getByText("周末活动"));
  expect(actions.onSelect).toHaveBeenCalledWith("weekend");
  fireEvent.press(screen.getByRole("button", { name: "完整对话" }));
  fireEvent.press(screen.getByRole("button", { name: "返回" }));
  expect(actions.onHistory).toHaveBeenCalledTimes(1);
  expect(actions.onBack).toHaveBeenCalledTimes(1);
});

test("searches title, summary and timeline literally and includes the match even late in a long event", () => {
  render(<MemoryList memories={memories} {...actions} />);
  const search = (text: string) => fireEvent.changeText(screen.getByLabelText("搜索记忆卡片"), text);
  search("  读书计划 ");
  expect(screen.getByText("标题命中")).toBeTruthy();
  expect(screen.getByText(/时间线 · 2026年1月1日 · …早{20}读书计划/)).toBeTruthy();
  search("[1]");
  expect(screen.queryByText("读书计划")).toBeNull();
  expect(screen.getByText(/\[1\]改到周日/)).toBeTruthy();
  search("book");
  expect(screen.getByText("总结 · 加入 Book Club")).toBeTruthy();
  search("  ");
  expect(screen.getByText("每天读一章")).toBeTruthy();
});

test("keeps literal matches in the original excerpts when lowercase would expand the prefix", () => {
  const text = "İ".repeat(25) + "跑步[Run]+" + "早".repeat(30);
  const memory = { ...base, title: "跑步[Run]+", summary: text, timeline: [{ id: "run", date: "2026-01-01", text }] };
  render(<MemoryList memories={[memory]} {...actions} />);
  fireEvent.changeText(screen.getByLabelText("搜索记忆卡片"), "跑步[run]+");
  const fragment = "…" + "İ".repeat(20) + "跑步[Run]+" + "早".repeat(20) + "…";
  expect(screen.getByText(`标题命中 总结 · ${fragment} 时间线 · 2026年1月1日 · ${fragment}`)).toBeTruthy();
});

test("combines category and query across list remounts and supports separate clear and reset actions", () => {
  function Parent({ visible }: { visible: boolean }) {
    const [filters, setFilters] = useState<MemoryFilters>({ category: "全部", query: "" });
    return visible ? <MemoryList memories={memories} filters={filters} onFiltersChange={setFilters} {...actions} /> : null;
  }
  const { rerender } = render(<Parent visible />);
  fireEvent.press(screen.getByRole("radio", { name: "关于我" }));
  fireEvent.changeText(screen.getByLabelText("搜索记忆卡片"), "book");
  rerender(<Parent visible={false} />);
  rerender(<Parent visible />);
  expect(screen.getByDisplayValue("book")).toBeTruthy();
  expect(screen.getByText("没有符合条件的记忆")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "清空搜索" }));
  expect(screen.getByText("读书计划")).toBeTruthy();
  expect(screen.queryByText("周末活动")).toBeNull();
  fireEvent.press(screen.getByRole("radio", { name: "关系" }));
  fireEvent.press(screen.getByRole("button", { name: "重置筛选" }));
  expect(screen.getByText("周末活动")).toBeTruthy();
});

test("distinguishes an empty library and formats calendar days without a timezone conversion", () => {
  render(<MemoryList memories={[]} {...actions} />);
  expect(screen.getByText("还没有记忆卡片")).toBeTruthy();
  expect(screen.queryByText("重置筛选")).toBeNull();
  expect(formatMemoryDate("2026-01-01")).toBe("2026年1月1日");
  expect(formatMemoryDate("invalid")).toBe("日期未知");
});
