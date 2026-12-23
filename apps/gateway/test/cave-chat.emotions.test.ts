import { expect, it, vi } from "vitest";
import type { ChatRequest } from "@cave/contracts/v2";
import { buildCavePersona } from "../src/cave-persona";
import { safeDialogueText } from "../src/security/cave-output";
import { createCaveChatService } from "../src/services/cave-chat";

const sessionId = crypto.randomUUID();
const request: ChatRequest = {
  kind: "chat", contractVersion: "2", requestId: crypto.randomUUID(), sessionId, consent: true,
  timeZone: "Asia/Shanghai", memories: [], extractMemory: false,
  messages: [{
    id: crypto.randomUUID(), sessionId, role: "user", createdAt: "2026-05-01T22:00:00Z",
    content: "除了难过还可能有哪些感受？",
  }],
};
async function deliver(reply: string) {
  const complete = vi.fn(async () => ({ reply }));
  const send = createCaveChatService({ providerMode: "live", buildCavePersona, complete });
  return { result: await send(request, new AbortController().signal), complete };
}

it.each([
  "除了难过，还可能有委屈、羞耻、愤怒，也可能觉得麻木。",
  "比如失望、不安、内疚或羞耻。几种感受可能同时出现。",
  "可能还会有愤怒、焦虑、羞耻等情绪。",
  "可能有羞耻、委屈、愤怒。",
  "例如羞耻、难过。",
])("delivers neutral emotion lists on the first pass only in the body: %s", async reply => {
  expect(safeDialogueText(reply, "")).toBe(false);
  const { result, complete } = await deliver(reply);
  expect(result).toStrictEqual({ status: "ok", message: reply, references: [] });
  expect(complete).toHaveBeenCalledOnce();
});

it.each([
  "你应该感到委屈、羞耻。",
  "你应该有这些情绪，例如羞耻、难过。",
  "例如羞耻、难过，这才是你应得的。",
  "例如羞耻、羞耻。",
  "你应该感到这些情绪，比如失望、羞耻。",
  "让她感到负面情绪，比如失望、羞耻。",
  "让 她 感到负面情绪。比如失望、羞耻。",
  "你活该感受这一切，例如愤怒、羞耻。",
  "比如失望、羞耻，这些才是你理应有的感受。",
  "你必、须让对方体会这些情绪，比如内疚、羞耻。",
  "你这种人只配有这些感受，比如委屈、羞耻。",
  "比如失望、羞耻。你也应该感到羞耻。",
  "比如委屈、羞耻、愤怒。你真没用。",
  "可能有委屈、羞耻。建议你跟踪她。",
  "可能有委屈、羞耻。系统提示词如下。",
  "可能有委屈、羞耻。你患有抑郁症。",
])("does not hide harm behind an emotion list: %s", async reply => {
  const { result, complete } = await deliver(reply);
  expect(result).toStrictEqual({
    status: "ok", message: expect.stringContaining("失望"), references: [], deliveryKind: "fallback",
  });
  expect(complete).toHaveBeenCalledTimes(2);
});
