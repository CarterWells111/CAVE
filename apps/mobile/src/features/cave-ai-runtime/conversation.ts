import {
  CHAT_SESSION_IDLE_MS, GREETING_DAILY_LIMIT, GREETING_INTERVAL_MS, ReportContextSchema,
  type ChatMessage, type ChatUsage, type ReportContext,
} from "@cave/contracts/v2";
import type { ReadyReport } from "../cave-bridge";
import type { LocalSession } from "./history";

export function introduction(name: string | undefined, address: "你" | "妳" = "妳") {
  return (name ? `${name}，` : "") + `${address}好。我是内界 AI，可以陪${address}聊身体、情绪、边界和亲密关系。` +
    "对话会保存在本机，一小时没聊就会开启新对话。" +
    `我可能把重要经历整理成记忆卡片。${address}可以查看、修改或删除卡片，关闭我对卡片的访问，也可以删除本机对话。` +
    `今天${address}想从哪里说起？`;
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

// Strip echoed public sections before either local persistence or later chat.
// Keep the surrounding analysis and question, even if punctuation was changed.
export function reportAnalysis(reply: string, report: ReportContext): string {
  const compact = (text: string) => text.replace(/[\s\p{P}]/gu, "");
  let text = reply;
  for (const section of Object.values(report.report.sections)) {
    const original = compact(section.text);
    if (!original) continue;
    const positions = Array.from(text.matchAll(/[^\s\p{P}]/gu), match => match.index);
    const content = compact(text);
    const ranges: Array<[number, number]> = [];
    for (let at = content.indexOf(original); at !== -1; at = content.indexOf(original, at + original.length)) {
      const start = Array.from(content.slice(0, at)).length;
      ranges.push([positions[start]!, positions[start + Array.from(original).length] ?? text.length]);
    }
    for (const [start, end] of ranges.reverse()) text = text.slice(0, start) + text.slice(end);
  }
  return compact(text) ? text.trim() : "关于这份共同报告，你更想先聊哪一点？";
}

// A choice alone refers to the assistant's suggestions. It does not establish
// a fact about the user. Longer disclosures still go through userText evidence checks.
export function isChoiceOnly(text: string) {
  return /^(?:我选|我想聊|就|选|先聊|聊聊)?第?[一二三四五六七八九十两\d]+(?:点|个|项|条|种|部分|个问题)?(?:吧|呢)?$/u
    .test(text.normalize("NFKC").replace(/[\s\p{P}]/gu, ""));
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
