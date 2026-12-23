import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { BackHandler } from "react-native";

import MemoryRoute from "../../../app/memory";
import { CaveLibraryContext, type Library } from "../cave-bridge";

const mockRouter = { replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
let mockAuth: { status: string; accountId?: string };
let mockAdult: string;
let mockId: string | string[] | undefined;
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: mockId }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));
jest.mock("../auth/runtime/AuthProvider", () => ({ useAuth: () => mockAuth }));
jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({ useAdultDeclaration: () => ({ status: mockAdult }) }));

const memory = {
  id: "sample", title: "晨跑", category: "经历", summary: "尝试慢跑。", updatedAt: "2026-09-01",
  revision: "rev:02", aiEnabled: true, timeline: [],
};
const entry = {
  id: "story", title: "跑步计划", updatedAt: "2026-09-02", messages: [
    { role: "user", id: "a", text: "早上想去公园。" },
    { role: "assistant", id: "b", text: "想几点出发？", links: [{ kind: "reference", id: "removed", title: "已撤销的引用" }] },
  ],
} as const;
function library(overrides: Partial<Library> = {}): Library {
  return {
    memories: [memory], history: [entry], error: null, loading: false, syncNotice: null,
    refresh: jest.fn(), updateMemory: jest.fn(), deleteMemory: jest.fn(), deleteHistory: jest.fn(),
    ...overrides,
  };
}
const route = (value: Library | null) => <CaveLibraryContext.Provider value={value}><MemoryRoute /></CaveLibraryContext.Provider>;
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));

beforeEach(() => {
  mockAuth = { status: "signedIn", accountId: "owner-a" };
  mockAdult = "authorized";
  mockId = undefined;
  jest.clearAllMocks();
});
afterEach(() => { jest.restoreAllMocks(); });

test("auth, adult and unavailable gates never read data or forward a private deep link", () => {
  const blocked = library();
  const read = jest.fn(() => [memory]);
  Object.defineProperty(blocked, "memories", { get: read });
  Object.defineProperty(blocked, "history", { get: read });
  mockId = memory.id;
  mockAuth = { status: "loading" };
  const view = render(route(blocked));
  expect(screen.getByText("正在读取记忆…")).toBeVisible();
  mockAuth = { status: "signedOut" };
  view.rerender(route(blocked));
  press("登录");
  expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/auth/email", params: { returnTo: "/memory" } });
  mockAuth = { status: "signedIn", accountId: "owner-a" };
  mockAdult = "public";
  view.rerender(route(blocked));
  press("确认年龄");
  expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/journey/adult-gate", params: { entry: "memory" } });
  expect(read).not.toHaveBeenCalled();
  mockAdult = "authorized";
  view.rerender(route(null));
  expect(screen.getByText(/记忆卡片暂不可用/)).toBeVisible();
  expect(screen.queryByText(memory.title)).toBeNull();
});

test("offline deep links resolve only current cards and handle invalidation without showing stale details", () => {
  mockAuth = { status: "offline", accountId: "owner-a" };
  mockId = memory.id;
  const source = library({ syncNotice: "已离线" });
  const view = render(route(source));
  expect(screen.getByText("记忆详情")).toBeVisible();
  expect(screen.getByText("已离线")).toBeVisible();
  view.rerender(route({ ...source, memories: [] }));
  expect(screen.queryByText(memory.summary)).toBeNull();
  press("重新加载");
  expect(source.refresh).toHaveBeenCalledTimes(1);
  press("返回");
  expect(screen.getByText("还没有记忆卡片")).toBeVisible();
  press("返回");
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test("search and category survive drill-down, but reset when changing account", () => {
  const source = library();
  const view = render(route(source));
  fireEvent.press(screen.getByRole("radio", { name: "经历" }));
  fireEvent.changeText(screen.getByLabelText("搜索记忆卡片"), "慢跑");
  press(/打开记忆，晨跑/);
  press("返回");
  expect(screen.getByDisplayValue("慢跑")).toBeVisible();
  expect(screen.getByRole("radio", { name: "经历" })).toBeChecked();
  press(/打开记忆，晨跑/);
  press("管理");
  fireEvent.changeText(screen.getByLabelText("标题"), "尚未保存的标题");
  mockAuth = { status: "signedIn", accountId: "owner-b" };
  view.rerender(route(library({ memories: [{ ...memory, title: "午休" }] })));
  expect(screen.queryByDisplayValue("尚未保存的标题")).toBeNull();
  expect(screen.queryByDisplayValue("慢跑")).toBeNull();
  expect(screen.getByRole("radio", { name: "全部" })).toBeChecked();
  expect(screen.getByText("午休")).toBeVisible();
});

test("failed reads have a safe retry and distinguish cached content from a missing library", () => {
  const source = library({ error: "sensitive response" });
  const view = render(route({ ...source, memories: [], history: [] }));
  press("重试");
  expect(source.refresh).toHaveBeenCalledTimes(1);
  view.rerender(route(source));
  expect(screen.getByText(memory.title)).toBeVisible();
  expect(screen.getByText(/刷新失败/)).toBeVisible();
  expect(screen.queryByText("sensitive response")).toBeNull();
});

function withConflicts() {
  const other = { ...memory, id: "other", title: "另一张卡片", summary: "其他同步内容" };
  const local = { ...memory, title: "本机晨跑", summary: "改到傍晚跑步。", revision: "local:01" };
  return library({
    memories: [other, { ...memory, revision: "view:03" }],
    conflicts: [
      { local: { ...other, summary: "其他本机内容", revision: "local:01" }, current: other },
      { local, current: memory },
    ],
    discardConflict: jest.fn().mockResolvedValue(undefined),
  });
}

test("a failed sync lets the user retry once without writing to the library", () => {
  const syncNotice = "暂时无法同步。仍可查看本机记忆，联网后重试。";
  const source = library({ syncNotice, conflicts: [] });
  const view = render(route(source));
  expect(screen.getByText(syncNotice)).toBeVisible();
  expect(source.refresh).not.toHaveBeenCalled();
  press("重试同步");
  expect(source.refresh).toHaveBeenCalledTimes(1);
  expect(source.updateMemory).not.toHaveBeenCalled();
  expect(source.deleteMemory).not.toHaveBeenCalled();
  expect(source.deleteHistory).not.toHaveBeenCalled();
  view.rerender(route({ ...source, loading: true }));
  expect(screen.queryByRole("button", { name: "重试同步" })).toBeNull();
  view.rerender(route({ ...source, syncNotice: null }));
  expect(screen.queryByText(syncNotice)).toBeNull();
  expect(screen.queryByRole("button", { name: "重试同步" })).toBeNull();
});

test("a conflict notice remains informational without retrying sync", () => {
  const syncNotice = "有不同版本的记忆，请打开详情核对。";
  const source = withConflicts();
  render(route({ ...source, syncNotice }));
  expect(screen.getByText(syncNotice)).toBeVisible();
  expect(screen.queryByRole("button", { name: "重试同步" })).toBeNull();
  expect(source.refresh).not.toHaveBeenCalled();
  expect(source.discardConflict).not.toHaveBeenCalled();
});

test("a deep link compares only the matching card and confirms discard with its current revision", async () => {
  mockId = memory.id;
  const source = withConflicts();
  render(route(source));
  expect(screen.queryByText(/改到傍晚跑步/)).toBeNull();
  press("对比两个版本");
  expect(screen.getByText(/改到傍晚跑步/)).toBeVisible();
  expect(screen.queryByText(/其他本机内容|其他同步内容|另一张卡片/)).toBeNull();
  press("保留同步版");
  expect(source.discardConflict).not.toHaveBeenCalled();
  await act(async () => { press("确认保留同步版"); });
  expect(source.discardConflict).toHaveBeenCalledTimes(1);
  expect(source.discardConflict).toHaveBeenCalledWith(memory.id, memory.revision);
  expect(source.updateMemory).not.toHaveBeenCalled();
  expect(source.deleteMemory).not.toHaveBeenCalled();
});

test.each(["switch", "revoke"])("a pending conflict confirmation and comparison are cleared on %s", change => {
  mockId = memory.id;
  const source = withConflicts();
  const view = render(route(source));
  press("对比两个版本");
  expect(screen.getByText(/改到傍晚跑步/)).toBeVisible();
  press("保留同步版");
  expect(screen.getByRole("button", { name: "确认保留同步版" })).toBeVisible();
  if (change === "switch") {
    mockAuth = { status: "signedIn", accountId: "owner-b" };
    const next = { ...memory, title: "午休", summary: "闭目休息。" };
    view.rerender(route(library({
      memories: [next],
      conflicts: [{ current: next, local: { ...next, summary: "午睡十分钟。", revision: "local:01" } }],
      discardConflict: jest.fn(),
    })));
    expect(screen.getByText("午休")).toBeVisible();
    expect(screen.queryByText(/午睡十分钟/)).toBeNull();
  } else {
    mockAdult = "public";
    view.rerender(route(source));
    expect(screen.getByRole("button", { name: "确认年龄" })).toBeVisible();
  }
  expect(screen.queryByText(/改到傍晚跑步/)).toBeNull();
  expect(screen.queryByRole("button", { name: "确认保留同步版" })).toBeNull();
  expect(source.discardConflict).not.toHaveBeenCalled();
  expect(source.updateMemory).not.toHaveBeenCalled();
});

test.each([true, false])("deletion returns just one level when the subscription updates first = %s", async early => {
  let finish!: () => void;
  const remove = jest.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const source = library({ deleteMemory: remove });
  const view = render(route(source));
  press(/打开记忆，晨跑/);
  press("管理");
  press("删除记忆");
  press("确认删除");
  expect(remove).toHaveBeenCalledWith(memory.id, memory.revision);
  if (early) view.rerender(route({ ...source, memories: [] }));
  await act(async () => finish());
  if (!early) view.rerender(route({ ...source, memories: [] }));
  expect(screen.getByText("还没有记忆卡片")).toBeVisible();
  expect(mockRouter.back).not.toHaveBeenCalled();
  press("返回");
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test("removing an open conversation during refresh returns to the history list immediately", () => {
  const source = library();
  const view = render(route(source));
  press("完整对话");
  press(/跑步计划/);
  view.rerender(route({ ...source, history: [] }));
  expect(screen.getByText("暂无对话")).toBeVisible();
  press("返回");
  expect(screen.getByText(memory.title)).toBeVisible();
});

test("full conversations show read-only text in local history, hide old links and require deletion confirmation", async () => {
  const remove = jest.fn().mockRejectedValueOnce(new Error("sensitive response")).mockResolvedValue(undefined);
  const source = library({ deleteHistory: remove });
  const view = render(route(source));
  press("完整对话");
  press(/跑步计划/);
  expect(screen.getByText("早上想去公园。")).toBeVisible();
  expect(screen.getByText("想几点出发？")).toBeVisible();
  expect(screen.queryByText("已撤销的引用")).toBeNull();
  expect(screen.getAllByRole("button")).toHaveLength(2);
  press("删除对话");
  press("取消");
  expect(remove).not.toHaveBeenCalled();
  press("删除对话");
  await act(async () => { press("确认删除"); });
  expect(screen.getByText("删除失败，请稍后重试。")).toBeVisible();
  expect(screen.queryByText("sensitive response")).toBeNull();
  await act(async () => { press("确认删除"); });
  expect(remove).toHaveBeenCalledWith(entry.id);
  expect(source.deleteMemory).not.toHaveBeenCalled();
  expect(source.updateMemory).not.toHaveBeenCalled();
  view.rerender(route({ ...source, history: [] }));
  expect(screen.getByText("暂无对话")).toBeVisible();
  expect(screen.queryByText("早上想去公园。")).toBeNull();
});

test("Android back unwinds history and revocation unmounts confirmation immediately", () => {
  let handleBack: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, handler) => {
    handleBack = handler;
    return { remove: jest.fn() };
  });
  const source = library();
  const view = render(route(source));
  press("完整对话");
  press(/跑步计划/);
  act(() => { expect(handleBack?.({ type: "hardwareBackPress", timeStamp: 1 })).toBe(true); });
  expect(screen.queryByText("早上想去公园。")).toBeNull();
  expect(screen.getByText("完整对话")).toBeVisible();
  press(/跑步计划/);
  press("删除对话");
  mockAdult = "public";
  view.rerender(route(source));
  expect(screen.queryByText("确认删除")).toBeNull();
  expect(screen.queryByText("早上想去公园。")).toBeNull();
  expect(source.deleteHistory).not.toHaveBeenCalled();
});
