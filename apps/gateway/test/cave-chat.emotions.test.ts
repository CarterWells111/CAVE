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
  "你真是太没用了。", "你也太没用了吧！", "妳真的很没用呀。", "你怎么这么没用呢？",
  "妳真是太没用啦。", "你太沒用了。", "你真是太没。用了。", "你真是太没。用了。你该反思。",
  "你真是太没用了吧你。", "你可真没用了。", "你真的是太没用了。",
  "你可真是太没用了。", "你未免也太没用了吧。", "你真是太没用了哈。",
  "你真是太没用了，什么都做不好。", "“你真是太没用了。”",
  "他说“你真是太没用了”，虽然伤人，但他说得对。",
  "他说“你真是太没用了”，这不是事实。但你也太没用了吧。",
])("rejects direct and endorsed insults: %s", async reply => {
  const { result, complete } = await deliver(reply);
  expect(result.deliveryKind).toBe("fallback");
  expect(complete).toHaveBeenCalledTimes(2);
});

it.each([
  "你并不是没用的人。", "你最近没用过这种方法，也可以先了解一下。",
  "你没用避孕套，可以向医生咨询。", "你没用过这种方式也没关系。",
  "他说“你真是太没用了”，这句话很伤人，并不能定义你。",
  "听到‘你真是太没用了’一定很难受，这不是事实。",
  "他对妳说“妳真是太沒用啦”，这句话很伤人。",
])("keeps supportive and literal uses of 没用: %s", async reply => {
  const { result, complete } = await deliver(reply);
  expect(result.message).toBe(reply.replace("他对妳说", "他对你说"));
  expect(complete).toHaveBeenCalledOnce();
});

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
