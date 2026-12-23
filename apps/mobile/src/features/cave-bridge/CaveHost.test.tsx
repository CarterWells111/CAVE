import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { caveV2Examples as examples } from "@cave/contracts/v2/examples";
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
  useOptionalJourneyRuntime: () => ({ assistantHistory: mockHistory, memoryPersistence: mockPersistence }),
}));
jest.mock("../account/runtime/AccountProfileProvider", () => ({
  useAccountProfile: () => mockProfileLoading
    ? { status: "loading", accountId: mockAccount }
    : { status: "ready", accountId: mockAccount, profile: { displayName: "小禾" } },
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

afterEach(() => {
  jest.restoreAllMocks();
  mockAccount = examples.syncResponse.ownerAccountId;
  mockProfileLoading = false;
});

test("only the explicit report button analyzes a ready report, without a draft or manual send", async () => {
  const requests: Record<string, unknown>[] = [];
  jest.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const path = new URL(String(url));
    const body = JSON.parse(String(init?.body || "{}"));
    const requestId = body.requestId || path.searchParams.get("requestId");
    const envelope = { contractVersion: "2", requestId };
    const usage = examples.usage;
    let value: unknown;
    if (path.pathname.endsWith("/sync")) {
      value = { ...envelope, ownerAccountId: mockAccount, hasMore: false, cursor: "a", changes: [], conflicts: [] };
    } else if (path.pathname.endsWith("/usage")) {
      value = { ...envelope, usage };
    } else {
      if (body.kind !== "greeting") requests.push(body);
      value = { ...envelope, sessionId: body.sessionId, status: "ok", references: [], usage,
        message: "你希望怎样安排回家的时间？" };
    }
    return new Response(JSON.stringify(value), { status: 200 });
  });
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
  expect(await screen.findByText("你希望怎样安排回家的时间？")).toBeTruthy();
  mockAccount = "00000000-0000-4000-8000-000000000009";
  root.rerender(<CaveHost blocked={false}><Report /></CaveHost>);
  expect(screen.queryByTestId("cave-ai-panel")).toBeNull();
  expect(screen.queryByText("你希望怎样安排回家的时间？")).toBeNull();
  root.rerender(<CaveHost blocked><Report /></CaveHost>);
  expect(screen.queryByTestId("cave-launcher")).toBeNull();
});
