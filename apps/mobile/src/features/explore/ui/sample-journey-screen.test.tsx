import * as SecureStore from "expo-secure-store";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { BackHandler, Dimensions, Image, Linking, StyleSheet } from "react-native";

import { SAMPLE_JOURNEYS } from "../catalog";
import { SampleJourneyScreen } from "./sample-journey-screen";

jest.mock("expo-secure-store", () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const first = SAMPLE_JOURNEYS[0]!;
const desire = SAMPLE_JOURNEYS[1]!;
const pleasure = SAMPLE_JOURNEYS[2]!;
const next = () => fireEvent.press(screen.getByRole("button", { name: "下一页" }));

it("prefetches the existing diagram before the reader chooses to reveal it", () => {
  const resolveAsset = jest.spyOn(Image, "resolveAssetSource").mockReturnValue({
    uri: "https://example.test/diagram.png", width: 1600, height: 900, scale: 1,
  });
  const prefetch = jest.spyOn(Image, "prefetch").mockResolvedValue(true);
  try {
    render(<SampleJourneyScreen journey={first} onExit={jest.fn()} />);
    expect(prefetch).toHaveBeenCalledWith("https://example.test/diagram.png");
    expect(screen.queryByTestId("journey-01-diagram-viewport")).toBeNull();
  } finally {
    prefetch.mockRestore();
    resolveAsset.mockRestore();
  }
});

it("offers a gentle reveal for the numbered diagram while keeping Chinese descriptions visible", () => {
  const exit = jest.fn();
  render(<SampleJourneyScreen journey={first} onExit={exit} />);
  expect(screen.getByLabelText("第 1 页，共 3 页")).toBeTruthy();
  expect(screen.getByText(first.pages[0].body)).toHaveProp("selectable", true);
  expect(screen.getByText("身体知识 · 待专业复核")).toBeTruthy();
  expect(screen.getByText(/下面是一张外阴结构示意图/u)).toBeTruthy();
  expect(screen.queryByTestId("journey-01-diagram-viewport")).toBeNull();
  expect(screen.getByText(/不想看图，也可以直接点下方的部位名称/u)).toBeTruthy();
  expect(screen.queryByText("你会怎么跟这位朋友说？")).toBeNull();
  fireEvent.press(screen.getByText("参考资料"));
  for (const source of first.pages[0].sources!) expect(screen.getByRole("button", { name: source.label })).toBeTruthy();
  expect(screen.getByRole("button", { name: "查看外阴结构图" })).toBeTruthy();
  expect(screen.queryByText("可选，不查看也可以继续")).toBeNull();
  for (const [index, name] of ["阴阜", "大阴唇", "阴蒂", "小阴唇", "尿道口", "阴道口", "肛门"].entries()) {
    expect(screen.getByRole("button", { name: `查看 ${index + 1} ${name}` })).toBeTruthy();
  }
  fireEvent.press(screen.getByRole("button", { name: "查看 6 阴道口" }));
  expect(screen.getByText("6 阴道口：在尿道口下方，通往体内的阴道。经血从这里流出。")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "查看外阴结构图" }));
  expect(screen.queryByText(/点图中的数字/u)).toBeNull();
  expect(screen.getByRole("button", { name: "NHS · 对照示意图认识外阴" })).toBeTruthy();
  expect(screen.getByText("结构图正在加载…")).toBeTruthy();
  expect(screen.getByLabelText(/模糊预览/u)).toBeTruthy();
  expect(screen.queryByTestId("journey-01-line-tail-1")).toBeNull();
  fireEvent(screen.getByTestId("journey-01-diagram"), "load");
  expect(screen.getByTestId("journey-01-diagram").props.blurRadius).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: "图中 1 阴阜" })).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "确认查看" }));
  expect(screen.getByTestId("journey-01-diagram")).toHaveProp("blurRadius", 0);
  expect(screen.getByText(/点图中的数字/u)).toBeTruthy();
  expect(screen.queryByText("结构图正在加载…")).toBeNull();
  expect(screen.queryByText(/用自己的手机拍照/u)).toBeNull();
  for (const [index, name] of ["阴阜", "大阴唇", "阴蒂", "小阴唇", "尿道口", "阴道口", "肛门"].entries()) {
    const marker = screen.getByRole("button", { name: `图中 ${index + 1} ${name}` });
    fireEvent.press(marker);
    expect(marker).toBeSelected();
    expect(screen.getByRole("button", { name: `查看 ${index + 1} ${name}` })).toBeSelected();
    expect(screen.getByText(new RegExp(`^${index + 1} ${name}：`, "u"))).toBeTruthy();
  }
  for (const number of [2, 4]) {
    const style = StyleSheet.flatten(screen.getByTestId(`journey-01-line-tail-${number}`).props.style);
    expect(style.left).toBe(0);
    expect(style.width).toBeGreaterThan(0);
  }
  for (const number of [1, 3, 5, 6, 7]) {
    const style = StyleSheet.flatten(screen.getByTestId(`journey-01-line-tail-${number}`).props.style);
    expect(style.left).toBeGreaterThan(0);
    expect(style.width).toBeGreaterThan(0);
  }
  fireEvent.press(screen.getByRole("button", { name: "隐藏图片" }));
  expect(screen.queryByTestId("journey-01-diagram-viewport")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "查看外阴结构图" }));
  fireEvent(screen.getByTestId("journey-01-diagram"), "load");
  expect(screen.getByTestId("journey-01-diagram").props.blurRadius).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "确认查看" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "返回上一页" })).toBeNull();
  next();
  expect(screen.getByLabelText("第 2 页，共 3 页")).toBeTruthy();
  expect(screen.getByText(/大阴唇和小阴唇之间有褶皱/u)).toBeTruthy();
  expect(screen.queryByText(/小编身边/u)).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: /大家是怎么知道/u }));
  expect(screen.getByText(/自动备份到云端/u)).toBeTruthy();
  next();
  expect(screen.getByLabelText("第 3 页，共 3 页")).toBeTruthy();
  expect(screen.getByText(first.pages[2].body)).toHaveProp("selectable", true);
  expect(screen.getByText(/外阴的颜色也看不出/u)).toBeTruthy();
  expect(screen.getByText(/建议尽早去妇科/u)).toBeTruthy();
  fireEvent.press(screen.getByText("参考资料"));
  expect(screen.getByText("ACOG · 外阴和阴道的健康")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "下一页" })).toBeNull();
  expect(exit).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: "返回地图" }));
  expect(exit).toHaveBeenCalledTimes(1);
});

it("keeps the central diagram crop within the screen width after rotation", () => {
  const original = Dimensions.get("window");
  act(() => Dimensions.set({ window: { ...original, width: 390, height: 844 } }));
  const view = render(<SampleJourneyScreen journey={first} onExit={jest.fn()} />);
  try {
    fireEvent.press(screen.getByRole("button", { name: "查看外阴结构图" }));
    const portraitViewport = StyleSheet.flatten(screen.getByTestId("journey-01-diagram-viewport").props.style);
    const portraitImage = StyleSheet.flatten(screen.getByTestId("journey-01-diagram").props.style);
    expect(portraitImage.width).toBeGreaterThan(portraitViewport.width);
    expect(portraitViewport.height / portraitViewport.width).toBeCloseTo(800 / 690);
    expect(portraitViewport.overflow).toBe("hidden");

    act(() => Dimensions.set({ window: { ...original, width: 844, height: 390 } }));
    const landscapeViewport = StyleSheet.flatten(screen.getByTestId("journey-01-diagram-viewport").props.style);
    const landscapeImage = StyleSheet.flatten(screen.getByTestId("journey-01-diagram").props.style);
    expect(landscapeViewport.width).toBeGreaterThan(portraitViewport.width);
    expect(landscapeViewport.width).toBeLessThanOrEqual(480);
    expect(landscapeImage.width).toBeGreaterThan(portraitImage.width);
    expect(landscapeViewport.height / landscapeViewport.width).toBeCloseTo(800 / 690);
  } finally {
    view.unmount();
    act(() => Dimensions.set({ window: original }));
  }
});

it("shows a retry action if the diagram cannot load", () => {
  render(<SampleJourneyScreen journey={first} onExit={jest.fn()} />);
  fireEvent.press(screen.getByRole("button", { name: "查看外阴结构图" }));
  fireEvent(screen.getByTestId("journey-01-diagram"), "error");
  expect(screen.getByRole("alert")).toHaveTextContent("图片加载失败，请重试。");
  fireEvent.press(screen.getByRole("button", { name: "重试加载图片" }));
  expect(screen.getByText("结构图正在加载…")).toBeTruthy();
  fireEvent(screen.getByTestId("journey-01-diagram"), "load");
  expect(screen.queryByTestId("journey-01-line-tail-1")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "确认查看" }));
  expect(screen.getByTestId("journey-01-line-tail-1")).toBeTruthy();
});

it("cancels without saving or leaving, then shares the acknowledged prompt across pages and journeys", () => {
  const openUrl = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
  const checkbox = () => screen.getByRole("checkbox", { name: "不再提示" });
  try {
    const view = render(<SampleJourneyScreen journey={first} onExit={jest.fn()} />);
    press("参考资料");
    press(first.pages[0].sources![0]!.label);
    expect(screen.getByText("这是英文原文")).toBeTruthy();
    expect(screen.getByLabelText(/Safari 地址栏截图/u)).toBeTruthy();
    expect(screen.getByText(/翻译成简体中文/u)).toBeTruthy();
    fireEvent.press(checkbox());
    expect(checkbox()).toBeChecked();
    press("取消打开原文");
    expect(openUrl).not.toHaveBeenCalled();
    expect(SecureStore.setItem).not.toHaveBeenCalled();
    next();
    next();
    press("参考资料");
    press("ACOG · 外阴和阴道的健康");
    expect(checkbox()).not.toBeChecked();
    expect(openUrl).not.toHaveBeenCalled();
    press("我知道了");
    expect(openUrl).toHaveBeenCalledWith(first.pages[2].sources![0]!.url);
    expect(SecureStore.setItem).not.toHaveBeenCalled();
    press(first.pages[2].sources![1]!.label);
    expect(screen.queryByText("这是英文原文")).toBeNull();
    expect(openUrl).toHaveBeenLastCalledWith(first.pages[2].sources![1]!.url);
    view.rerender(<SampleJourneyScreen journey={desire} onExit={jest.fn()} />);
    press("参考资料");
    press(desire.pages[0].sources![0]!.label);
    expect(openUrl).toHaveBeenLastCalledWith(desire.pages[0].sources![0]!.url);
  } finally {
    openUrl.mockRestore();
  }
});

it("uses the 01 three-page layout and collapsed references for 02", () => {
  const exit = jest.fn();
  render(<SampleJourneyScreen journey={desire} onExit={exit} />);
  for (const [index, page] of desire.pages.entries()) {
    expect(screen.getByLabelText(`第 ${index + 1} 页，共 3 页`)).toBeTruthy();
    expect(screen.getByText(page.title)).toHaveProp("selectable", true);
    expect(screen.getByText(page.body)).toHaveProp("selectable", true);
    for (const source of page.sources!) expect(screen.queryByText(source.label)).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: "参考资料" }));
    for (const source of page.sources!) expect(screen.getByRole("button", { name: source.label })).toBeTruthy();
    if (index < desire.pages.length - 1) next();
  }
  expect(screen.getByText(desire.pages[2].footer!)).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "返回地图" }));
  expect(exit).toHaveBeenCalledTimes(1);
});

it("lets readers open the optional questions in 02 independently", () => {
  render(<SampleJourneyScreen journey={desire} onExit={jest.fn()} />);
  const press = (name: string) => fireEvent.press(screen.getByRole("button", { name }));
  for (const [index, page] of desire.pages.entries()) {
    for (const card of page.cards!) {
      expect(screen.queryByText(card.body)).toBeNull();
      press(`${card.title}，展开`);
      expect(screen.getByText(card.body)).toHaveProp("selectable", true);
    }
    if (index < desire.pages.length - 1) next();
  }
  const [closed, open] = desire.pages[2].cards!;
  press(`${closed!.title}，收起`);
  expect(screen.queryByText(closed!.body)).toBeNull();
  expect(screen.getByText(open!.body)).toBeTruthy();
  press("返回上一页");
  expect(screen.queryByText(desire.pages[1].cards![0]!.body)).toBeNull();
});

it("lets readers open pleasure cards independently and continue without opening them all", () => {
  render(<SampleJourneyScreen journey={pleasure} onExit={jest.fn()} />);
  expect(screen.getByText("亲密方式 · 待专业复核")).toBeTruthy();
  expect(screen.getByText("亲密没有固定顺序")).toBeTruthy();
  next();
  expect(screen.getByText("认识不同的亲密方式")).toBeTruthy();
  expect(screen.getByRole("button", { name: "独自探索，可选，展开" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "肛门纳入，展开补充，展开" })).toBeTruthy();
  expect(screen.queryByText(pleasure.pages[1].cards?.[2]?.body ?? "missing")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "手指触碰外阴，展开" }));
  expect(screen.getByText(pleasure.pages[1].cards?.[2]?.body ?? "missing")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "手指触碰外阴，收起" }));
  expect(screen.queryByText(pleasure.pages[1].cards?.[2]?.body ?? "missing")).toBeNull();
  expect(screen.getByText("任何时候、出于任何原因，都可以暂停或停止。")).toBeTruthy();
  next();
  expect(screen.getByText("选择可以留给自己")).toBeTruthy();
  expect(screen.queryByTestId("journey-01-diagram-viewport")).toBeNull();
});

it("returns one page at a time without exiting or retaining a completion state", () => {
  const exit = jest.fn();
  render(<SampleJourneyScreen journey={first} onExit={exit} />);
  next();
  next();
  fireEvent.press(screen.getByRole("button", { name: "返回上一页" }));
  expect(screen.getByLabelText("第 2 页，共 3 页")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "返回上一页" }));
  expect(screen.getByLabelText("第 1 页，共 3 页")).toBeTruthy();
  expect(exit).not.toHaveBeenCalled();
});

it.each([1, 2, 3])("exits from page %i", (page) => {
  const exit = jest.fn();
  render(<SampleJourneyScreen journey={first} onExit={exit} />);
  for (let index = 1; index < page; index += 1) next();
  fireEvent.press(screen.getByRole("button", { name: "退出旅程" }));
  expect(exit).toHaveBeenCalledTimes(1);
});

it("resets to page one when the journey id changes, including when switching back", () => {
  const exit = jest.fn();
  const view = render(<SampleJourneyScreen journey={first} onExit={exit} />);
  next();
  next();
  view.rerender(<SampleJourneyScreen journey={pleasure} onExit={exit} />);
  expect(screen.getByLabelText("第 1 页，共 3 页")).toBeTruthy();
  expect(screen.getByText(pleasure.title)).toBeTruthy();
  expect(screen.queryByText(first.title)).toBeNull();
  next();
  view.rerender(<SampleJourneyScreen journey={first} onExit={exit} />);
  expect(screen.getByLabelText("第 1 页，共 3 页")).toBeTruthy();
});

it("starts fresh on a later entry to the same journey", () => {
  const view = render(<SampleJourneyScreen journey={first} onExit={jest.fn()} />);
  next();
  view.unmount();
  render(<SampleJourneyScreen journey={first} onExit={jest.fn()} />);
  expect(screen.getByLabelText("第 1 页，共 3 页")).toBeTruthy();
});

it("consumes hardware back, goes to the previous page, then exits at page one, and removes listeners", () => {
  let hardwareBack: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
  const remove = jest.fn();
  const listener = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_event, handler) => {
    hardwareBack = handler;
    return { remove };
  });
  try {
    const exit = jest.fn();
    const view = render(<SampleJourneyScreen journey={first} onExit={exit} />);
    next();
    next();
    act(() => { expect(hardwareBack?.({ type: "hardwareBackPress", timeStamp: 0 })).toBe(true); });
    expect(screen.getByLabelText("第 2 页，共 3 页")).toBeTruthy();
    act(() => { expect(hardwareBack?.({ type: "hardwareBackPress", timeStamp: 0 })).toBe(true); });
    expect(screen.getByLabelText("第 1 页，共 3 页")).toBeTruthy();
    act(() => { expect(hardwareBack?.({ type: "hardwareBackPress", timeStamp: 0 })).toBe(true); });
    expect(exit).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(remove).toHaveBeenCalledTimes(listener.mock.calls.length);
  } finally {
    listener.mockRestore();
  }
});

it("uses the scrolling core page shell with a visible progress header at large fonts", () => {
  const original = Dimensions.get("window");
  act(() => Dimensions.set({ window: { ...original, width: 320, fontScale: 2.5 } }));
  const view = render(<SampleJourneyScreen journey={first} onExit={jest.fn()} />);
  try {
    expect(screen.getByTestId("sample-journey-scroll")).toHaveProp("horizontal", false);
    expect(screen.getByTestId("screen-fixed-header")).toBeTruthy();
    expect(screen.getByText(first.pages[0].body).props.numberOfLines).toBeUndefined();
    const style = StyleSheet.flatten(screen.getByRole("button", { name: "下一页" }).props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
    expect(style.flexWrap).toBe("wrap");
  } finally {
    view.unmount();
    act(() => Dimensions.set({ window: original }));
  }
});


it("omits the question-mark help on every sample journey page", () => {
  const exit = jest.fn();
  render(<SampleJourneyScreen journey={pleasure} onExit={exit} />);
  for (let index = 0; index < pleasure.pages.length; index += 1) {
    const page = pleasure.pages[index]!;
    expect(screen.getByText(page.body)).toBeTruthy();
    expect(screen.queryByRole("button", { name: `${page.title}，帮助` })).toBeNull();
    if (index < pleasure.pages.length - 1) next();
  }
  expect(exit).not.toHaveBeenCalled();
});
