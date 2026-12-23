import { act, fireEvent, fireEventAsync, render, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { caveV2Examples as examples } from "@cave/contracts/v2/examples";
import { DEFAULT_ACCOUNT_DISPLAY_NAME } from "../account/domain/account-profile";
import { InMemoryAssistantHistoryRepository } from "../assistant/history/in-memory-assistant-history-repository";
import { InMemoryMemoryPersistence } from "../memory-storage";
import { CaveHost } from "./CaveHost";
import { useCaveActions } from "./index";

const mockRouter = { push: jest.fn() };
const mockHistory = new InMemoryAssistantHistoryRepository();
const mockPersistence = new InMemoryMemoryPersistence();
const mockToken = jest.fn(async () => "test-only");
let mockAccount = examples.syncResponse.ownerAccountId;
let mockProfileLoading = false;
let mockDisplayName = "小禾";
let mockDraft: { ageConfirmed: boolean; prefaceRead: boolean } | null;
const mockShell = { load: jest.fn() };
let mockId = 0;
jest.mock("expo-crypto", () => ({
  randomUUID: () => `10000000-0000-4000-8000-${String(++mockId).padStart(12, "0")}`,
}));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter, usePathname: () => "/rooms/example",
}));
jest.mock("../auth/runtime/AuthProvider", () => ({
  useAuth: () => ({ accountId: mockAccount, status: "signedIn", getAssistantAccessToken: mockToken }),
}));
jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({
  useAdultDeclaration: () => ({ status: "authorized" }),
  useOptionalJourneyRuntime: () => ({
    snapshot: mockDraft, shellState: mockShell, assistantHistory: mockHistory, memoryPersistence: mockPersistence,
  }),
}));
jest.mock("../account/runtime/AccountProfileProvider", () => ({
  useAccountProfile: () => mockProfileLoading
    ? { status: "loading", accountId: mockAccount }
    : { status: "ready", accountId: mockAccount, profile: { displayName: mockDisplayName } },
}));
jest.mock("../../config/gateway", () => ({
  getGatewayUrl: () => "https://local.invalid", isAllowedGatewayUrl: () => true,
}));

function Report() {
  const actions = useCaveActions();
  return <Text onPress={() => actions?.discussReport({
    scenarioId: "first-overnight", status: "ready",
    sections: {
      commonAndDifferences: "双方都愿意一起度过周末，对睡前需要的安静时间有不同期待。",
      adviceForBoth: "先谈好各自的作息习惯和休息空间，任何一方都可以随时调整计划。",
      nextSteps: "出发前一起确认休息安排，并约好想提前回家时怎样互相告知。",
    },
  })}>聊一聊</Text>;
}

beforeEach(() => {
  mockDraft = { ageConfirmed: true, prefaceRead: true };
  mockShell.load.mockReset();
  mockToken.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
  mockAccount = examples.syncResponse.ownerAccountId;
  mockProfileLoading = false;
  mockDisplayName = "小禾";
});

test("unread and revoked declarations keep chat, memory sync and greetings inactive", async () => {
  mockGateway();
  const history = jest.spyOn(mockHistory, "list");
  mockDraft = { ageConfirmed: true, prefaceRead: false };
  const root = render(<CaveHost blocked={false}><Report /></CaveHost>);
  fireEvent.press(screen.getByText("聊一聊"));
  await act(async () => undefined);
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
  expect(history).not.toHaveBeenCalled();
  expect(mockToken).not.toHaveBeenCalled();
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(mockShell.load).not.toHaveBeenCalled();
  mockDraft.prefaceRead = true;
  root.rerender(<CaveHost blocked={false}><Report /></CaveHost>);
  fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  await screen.findByTestId("cave-ai-panel");
  mockDraft.ageConfirmed = false;
  root.rerender(<CaveHost blocked={false}><Report /></CaveHost>);
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
});

test("a legacy completion unlocks services only after a successful lookup", async () => {
  mockGateway();
  mockDraft = null;
  let finish!: () => void;
  mockShell.load.mockReturnValueOnce(new Promise<void>(resolve => { finish = () => resolve(); })
    .then(() => ({ initialJourneyId: "old", initialJourneyCompletedAt: "2026-05-01T00:00:00Z" })));
  const root = render(<CaveHost blocked={false}><Report /></CaveHost>);
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
  expect(mockToken).not.toHaveBeenCalled();
  await act(async () => finish());
  fireEvent.press(await screen.findByRole("button", { name: "内界 AI" }));
  const field = await screen.findByLabelText("发给内界 AI 的消息");
  fireEvent.changeText(field, "尚未发送");
  root.rerender(<CaveHost blocked={false}><Report /></CaveHost>);
  expect(mockShell.load).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("发给内界 AI 的消息")).toHaveProp("value", "尚未发送");
});

function mockGateway(suggestions?: string[], used = examples.usage.used, failFirstChat = false) {
  const requests: Record<string, unknown>[] = [];
  jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const path = new URL(String(url));
    const body = JSON.parse(String(init?.body || "{}"));
    const requestId = body.requestId || path.searchParams.get("requestId");
    const envelope = { contractVersion: "2", requestId };
    const usage = { ...examples.usage, used };
    let value: unknown;
    if (path.pathname.endsWith("/sync")) {
      value = { ...envelope, ownerAccountId: mockAccount, hasMore: false, cursor: "a", changes: [], conflicts: [] };
    } else if (path.pathname.endsWith("/usage")) {
      value = { ...envelope, usage };
    } else {
      if (body.kind !== "greeting") requests.push(body);
      if (failFirstChat && body.kind === "chat" && requests.length === 1) return new Response(null, { status: 503 });
      value = { ...envelope, sessionId: body.sessionId, status: "ok", references: [], usage,
        message: "你希望怎样安排回家的时间？",
        ...(body.kind !== "greeting" && suggestions ? { suggestions } : {}) };
    }
    return new Response(JSON.stringify(value), { status: 200 });
  });
  return requests;
}

test("a service failure offers a manual retry and preserves the suggested draft's extraction boundary", async () => {
  mockAccount = "00000000-0000-4000-8000-000000000083";
  const choice = "我想先想想自己的感受";
  const requests = mockGateway(["怎样约定回家时间？", choice, "能帮我练习怎么开口吗？"], examples.usage.used, true);
  render(<CaveHost blocked={false}><Report /></CaveHost>);
  const open = () => fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  const reopen = () => { fireEvent.press(screen.getByLabelText("收起")); open(); };
  open();
  await screen.findByText(/一小时/);
  fireEvent.changeText(screen.getByLabelText("发给内界 AI 的消息"), "怎样分辨关系中是否被越界？");
  fireEvent.press(screen.getByLabelText("发送"));
  expect(await screen.findByText(/服务暂时不可用/)).toBeVisible();
  expect(screen.queryByText(/网络连接失败/)).toBeNull();
  expect(requests).toHaveLength(1);
  reopen();
  fireEvent.press(screen.getByRole("button", { name: "重试" }));
  fireEvent.press(await screen.findByRole("button", { name: choice }));
  expect(requests[1]).toEqual(requests[0]);
  reopen();
  fireEvent.press(screen.getByLabelText("发送"));
  await waitFor(() => expect(requests).toHaveLength(3));
  expect(requests[2]).toMatchObject({ kind: "chat", extractMemory: false });
  expect(requests[2]?.requestId).not.toBe(requests[0]?.requestId);
});

test("only the explicit report button analyzes a ready report, without a draft or manual send", async () => {
  const requests = mockGateway();
  mockProfileLoading = true;
  const root = render(<CaveHost blocked={false}><Report /></CaveHost>);
  fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  expect(screen.queryByText(/希望我怎么称呼你/)).toBeNull();
  mockProfileLoading = false;
  root.rerender(<CaveHost blocked={false}><Report /></CaveHost>);
  expect(await screen.findByText(/小禾，你好/)).toBeTruthy();
  expect(requests).toHaveLength(0);
  fireEvent.press(screen.getByLabelText("收起"));
  fireEvent.press(screen.getByText("聊一聊"));
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0]).toMatchObject({ kind: "report", memories: [], messages: [],
    reportContext: examples.reportRequest.kind === "report" && examples.reportRequest.reportContext });
  expect(requests[0]?.extractMemory).not.toBe(true);
  expect(requests[0]).toMatchObject({ includeSuggestions: true, nickname: "小禾", addressPreference: "你" });
  expect(await screen.findByText("你希望怎样安排回家的时间？")).toBeTruthy();
  mockAccount = "00000000-0000-4000-8000-000000000009";
  root.rerender(<CaveHost blocked={false}><Report /></CaveHost>);
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
  expect(screen.queryByText("你希望怎样安排回家的时间？")).toBeNull();
  root.rerender(<CaveHost blocked><Report /></CaveHost>);
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
});

test("a reply offers three editable next steps and a new chat keeps the quota and archived conversation", async () => {
  mockAccount = "00000000-0000-4000-8000-000000000081";
  mockDisplayName = DEFAULT_ACCOUNT_DISPLAY_NAME;
  const choices = ["怎样约定回家时间？", "我想先想想自己的感受", "能帮我练习怎么开口吗？"];
  const requests = mockGateway(choices);
  render(<CaveHost blocked={false}><Report /></CaveHost>);
  fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  await screen.findByText(/一小时/);
  const input = () => screen.getByLabelText("发给内界 AI 的消息");
  fireEvent.changeText(input(), "我担心说想早点回家会让对方失望");
  fireEvent.press(screen.getByLabelText("发送"));
  await screen.findByText(choices[0]!);
  for (const choice of choices) expect(screen.getByText(choice)).toBeVisible();
  expect(requests[0]).toMatchObject({ kind: "chat", includeSuggestions: true, nickname: "你", addressPreference: "你" });
  expect(screen.getByText(/98%/)).toBeVisible();
  fireEvent.press(screen.getByText(choices[1]!));
  expect(input()).toHaveProp("value", choices[1]);
  fireEvent.changeText(input(), "");
  fireEvent.press(screen.getByLabelText("开启新会话"));
  expect(screen.getByTestId("cave-opening")).toBeVisible();
  expect(screen.queryByText("你希望怎样安排回家的时间？")).toBeNull();
  for (const choice of choices) expect(screen.queryByText(choice)).toBeNull();
  expect(screen.getByText(/98%/)).toBeVisible();
  expect(input()).toHaveProp("value", "");
  expect(requests).toHaveLength(1);
  const rows = await mockHistory.list(mockAccount);
  const archived = rows.find(row => row.id === requests[0]?.sessionId);
  expect(archived?.turns.at(-1)?.response.message).toBe("你希望怎样安排回家的时间？");
  expect(JSON.stringify(archived)).not.toContain(choices[1]);

  const next = "我想梳理一下最近的情绪";
  fireEvent.press(screen.getByRole("button", { name: next }));
  expect(input()).toHaveProp("value", next);
  expect(requests).toHaveLength(1);
  fireEvent.press(screen.getByLabelText("发送"));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(screen.queryByTestId("cave-opening")).toBeNull();
  expect(requests[1]?.extractMemory).toBe(false);
  expect(requests[1]?.sessionId).not.toBe(requests[0]?.sessionId);
  expect(requests[1]?.messages).toEqual([expect.objectContaining({ role: "user", content: next })]);
});

test("saving a new session can be retried at zero quota without submitting a message or losing a draft", async () => {
  mockAccount = "00000000-0000-4000-8000-000000000082";
  const requests = mockGateway(undefined, examples.usage.limit);
  render(<CaveHost blocked={false}><Report /></CaveHost>);
  fireEvent.press(screen.getByRole("button", { name: "内界 AI" }));
  await screen.findByText(/剩余 0%/);
  await waitFor(async () => expect((await mockHistory.list(mockAccount)).some(row => row.turns.length)).toBe(true));
  const saves = jest.spyOn(mockHistory, "save").mockRejectedValueOnce(new Error("storage unavailable"));
  jest.spyOn(mockHistory, "delete").mockRejectedValueOnce(new Error("storage unavailable"));
  fireEvent.press(screen.getByLabelText("开启新会话"));
  const retry = await screen.findByRole("button", { name: "重试本机保存" });
  expect(screen.getByText(/重启后可能恢复旧对话/)).toBeVisible();
  const input = screen.getByLabelText("发给内界 AI 的消息");
  fireEvent.changeText(input, "明天接着说");
  await fireEventAsync.press(retry);
  expect(saves).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/重启后可能恢复旧对话/)).toBeNull();
  expect(input).toHaveProp("value", "明天接着说");
  expect(screen.getByLabelText("发送")).toBeDisabled();
  expect(requests).toHaveLength(0);
});
