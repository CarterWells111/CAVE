import {
  CHAT_SESSION_IDLE_MS, GREETING_DAILY_LIMIT, GREETING_INTERVAL_MS, ReportContextSchema,
  type ChatMessage, type ChatUsage,
} from "@cave/contracts/v2";
import type { ReadyReport } from "../cave-bridge";
import type { LocalSession } from "./history";

export function introduction(name: string | undefined) {
  return (name ? `${name}，你好。` : "你好。") +
    "我是内界 AI，可以陪你聊身体、情绪、边界和亲密关系。对话会保存在本机，一小时没聊就会开启新对话。" +
    "我可能把重要经历整理成记忆卡片。你可以在右上角查看、修改、关闭我对卡片的访问，或删除卡片和本机对话。" +
    (name ? "今天你想从哪里说起？" : "你希望我怎么称呼你？");
}

export function canGreet(usage: ChatUsage, now: number) {
  return usage.greetingsUsed < GREETING_DAILY_LIMIT && now < Date.parse(usage.resetsAt)
    && (usage.lastGreetingAt === null || now - Date.parse(usage.lastGreetingAt) >= GREETING_INTERVAL_MS);
}

// Build only the three public sections. No spread of room objects or private answers.
export function publicReport(report: ReadyReport) {
  const sections = report?.sections;
  return ReportContextSchema.safeParse({
    explicitConsent: true,
    report: {
      status: report?.status,
      version: "paired-report-v0.2",
      scenarioId: report?.scenarioId,
      sections: {
        commonAndDifferences: { text: sections?.commonAndDifferences },
        adviceForBoth: { text: sections?.adviceForBoth },
        nextSteps: { text: sections?.nextSteps },
      },
    },
  });
}

// Only a contiguous, untainted suffix may be replayed. An assistant can draw on
// memory even without citing it, so the entire affected exchange is a boundary.
export function requestMessages(session: LocalSession): ChatMessage[] {
  let available = 12000;
  let next = session.lastActivityAt;
  const messages: ChatMessage[] = [];
  for (let i = session.messages.length - 1; i >= 0 && messages.length < 24; i--) {
    const line = session.messages[i]!;
    const time = Date.parse(line.createdAt);
    const current = i === session.messages.length - 1;
    if ((!current && !line.replay) || line.links?.length || line.text.length > available
      || time > next || next - time >= CHAT_SESSION_IDLE_MS) break;
    messages.unshift({
      id: line.id, sessionId: session.id, role: line.role, content: line.text, createdAt: line.createdAt,
    });
    available -= line.text.length;
    next = time;
  }
  return messages;
}
