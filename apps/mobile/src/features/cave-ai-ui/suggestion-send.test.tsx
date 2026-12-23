import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ChatRequest } from "@cave/contracts/v2";

import { InMemoryAssistantHistoryRepository } from "../assistant/history/in-memory-assistant-history-repository";
import { useCaveChat, type CaveChatOptions } from "../cave-ai-runtime";
import { CaveChat } from "./CaveChat";

let mockCounter = 0;
jest.mock("expo-crypto", () => ({
  randomUUID: () => `10000000-0000-4000-8000-${String(++mockCounter).padStart(12, "0")}`,
}));

const suggestions = ["那第一句怎么说？", "我想先弄清楚自己的底线", "能帮我演练一下这段对话吗？"];

function Chat({ options }: { options: CaveChatOptions }) {
  const chat = useCaveChat(options);
  return <CaveChat {...chat} panel="full" onPanelChange={jest.fn()} onOpenRooms={jest.fn()} onOpenMemory={jest.fn()} />;
}

afterEach(() => { jest.useRealTimers(); });

test.each(suggestions)("selecting %s only fills the draft, then sends the exact user turn once", async text => {
  jest.useFakeTimers({ now: Date.parse("2026-02-17T09:00:00Z") });
  const requests: ChatRequest[] = [];
  const fetch: typeof globalThis.fetch = async (url, init) => {
    const request: ChatRequest | null = init?.method === "GET" ? null : JSON.parse(String(init?.body));
    if (request) requests.push(request);
    const body = {
      contractVersion: "2", requestId: request?.requestId ?? new URL(String(url)).searchParams.get("requestId"),
      usage: {
        timeZone: "UTC", localDate: "2026-02-17", measuredAt: new Date().toISOString(),
        resetsAt: "2026-02-18T00:00:00Z", limit: 50, used: requests.length,
        greetingLimit: 2, greetingsUsed: 2, lastGreetingAt: new Date().toISOString(),
      },
      ...(request && {
        status: "ok", sessionId: request.sessionId, references: [],
        message: "可以先说清楚自己能接受什么。", suggestions,
      }),
    };
    return { status: 200, ok: true, text: async () => JSON.stringify(body) } as Response;
  };
  render(<Chat options={{
    enabled: true, accountId: "00000000-0000-4000-8000-000000000001",
    historyRepository: new InMemoryAssistantHistoryRepository(), applyProposal: async () => null,
    baseUrl: "https://example.invalid", getAccessToken: async () => "synthetic", fetch,
  }} />);
  const input = screen.getByLabelText("发给内界 AI 的消息");
  const send = () => fireEvent.press(screen.getByRole("button", { name: "发送" }));
  fireEvent.changeText(input, "怎么跟朋友说我的边界？");
  await act(async () => { send(); });
  await act(async () => {
    jest.advanceTimersByTime(350);
    fireEvent.press(screen.getByRole("button", { name: text }));
  });
  expect(screen.getByDisplayValue(text)).toBeVisible();
  expect(requests).toHaveLength(1);
  await act(async () => { send(); send(); });
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({ kind: "chat", extractMemory: false, includeSuggestions: true });
  expect(requests[1]?.messages.at(-1)).toMatchObject({ role: "user", content: text });
  for (const other of suggestions.filter(choice => choice !== text)) {
    expect(JSON.stringify(requests[1])).not.toContain(other);
  }
});
