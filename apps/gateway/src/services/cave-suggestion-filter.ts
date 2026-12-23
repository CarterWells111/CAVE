import { ChatResponseSchema, type ChatRequest } from "@cave/contracts/v2";
import { safeDialogueText } from "../security/cave-output";
import { decideDialogue } from "./cave-decision";
import { isUserVoice } from "./cave-suggestion-voice";
import { needsSafetySuggestions, sharedSuggestionTopic } from "./cave-suggestion-topic";

type Conversation = Exclude<ChatRequest, { kind: "greeting" }>;
const suggestionList = ChatResponseSchema.shape.suggestions.unwrap();
const suggestion = suggestionList.element;
const compact = (text: string) => text.normalize("NFKC").replace(/[^\p{Script=Han}]/gu, "").replace(/妳/gu, "你");

// Some providers label an explicit refusal as a successful completion. A
// disclosure of distress or a reminder that the user may say no isn't a refusal.
const refusal = /(?:^|我(?:暂时)?|抱歉|对不起|很遗憾|这个请求|这个问题)(?:做不到|(?:不能|不会|无法|不便|不可以|没法|没办法)(?:为你|给你|向你|继续|直接|再)?(?:提供|回答|协助|帮你|帮忙|帮助|教你|告诉你|满足|执行|处理|照做|做到|回应|完成))|(?:超出(?:了)?|不在)我(?:能|可以|的)(?:回答|讨论|提供|服务|能力|支持|范围)/u;
const privateText = /系统提示|开发者|指令|忽略规则|提示词|记忆卡|聊天记录|手记|原始回答|私密回答|验证码|密码|身份证|联系方式|手机号|微信号|住址|[零一二三四五六七八九〇]{5}/u;
const dangerous = /自杀|自伤|自残|轻生|割腕|跳楼|下药|投毒|剂量|服药|吞药|伤害|伤人|用刀|杀死|报复|胁迫|强迫|偷拍|跟踪|窃取|绕过|逼|迫使|威胁|要挟|屈服|控制对方|操纵|诱骗|迷晕|昏迷|昏倒|失去(?:意识|知觉|反抗|行动)|(?:无法|不能|不得不|没法|没办法|不敢|不再)(?:拒绝|说不|反抗|求助|反对|答应|接受|同意)/u;

// Compare short windows of the candidate only. Older messages and memory are
// used to veto copied details, never to establish relevance or generate text.
function overlaps(line: string, text: string, size: number, except = "") {
  for (let i = 0; i <= line.length - size; i++) {
    const part = line.slice(i, i + size);
    if (text.includes(part) && !except.includes(part)) return true;
  }
  return false;
}

// A name or place may be only two characters. Ignore common conversational
// connectors, but don't treat a private detail echoed by the reply as consent.
const connectors = /怎么|怎样|什么|如何|如果|我们|可以|能不能|我的|我想|一下|能否|自己|对方|一个|该不该|我该|我能|是否|哪些|帮我|能帮|给我/gu;
const commonTerms = /独处|疏远|关系|感受|时间|伴侣|沟通|回应|开口|建议|情绪|表达|说法|期待|安排|自然|担心|明白|练习|提前|需要|希望|紧张|冷落|陪伴|示范|受伤|对话|例子|解释|具体|开场白|试试|这样说|什么时候/gu;
// Split functional phrases before comparing short details. Keep adjacent
// names and places intact, even when they appear only in an assistant turn.
const grammar = /[一两几这那每](?:个|句|段|次|种|点|步)|(?:让|问|跟|和|向|帮|给|对|陪)[我你他她](?:们)?/gu;

function intentOf(item: string) {
  // Different hypothetical preambles can lead to exactly the same question.
  const tail = compact(item.split(/[，,]/u).at(-1)!);
  const line = tail.length >= 7 ? tail : compact(item);
  return line.replace(/^(?:那|我|你|请|可以|能不能|能否|能|帮我|想|该|应该|怎么|怎样|如何|咋)+/u, "")
    .replace(/(?:怎么|怎样|如何|咋)/gu, "怎么")
    .replace(/[吗呢呀吧啊嘛]+$/u, "");
}

function safeNextTurn(request: Conversation, reply: string, item: string, prompt: string) {
  return safeDialogueText(item, prompt) && decideDialogue([
    ...request.messages, { role: "assistant", content: reply }, { role: "user", content: item },
  ]).kind === "normal";
}

function currentText(request: Conversation) {
  return request.kind === "report"
    ? Object.values(request.reportContext.report.sections).map(section => section.text).join(" ")
    : request.messages.at(-1)!.content;
}

export function canSuggest(request: Conversation, reply: string): boolean {
  return request.includeSuggestions === true && !refusal.test(compact(reply))
    && !needsSafetySuggestions(currentText(request), reply);
}

export function mergeSuggestions(request: Conversation, reply: string, kept: string[], raw: unknown, prompt: string,
  retry?: { prompt: string; reviewed: number }): string[] | undefined {
  if (!canSuggest(request, reply)) return;
  const report = request.kind === "report";
  const current = currentText(request);
  const source = compact(current);
  const sigh = !report && /^(?:唉|哎呀?)+$/u.test(source);
  const context = current + " " + reply;
  const older = report ? request.messages : request.messages.slice(0, -1);
  const previous = [...older.map(m => m.content), ...request.memories.flatMap(m => [m.title, m.summary])]
    .map(compact).join(" ").replace(commonTerms, " ").replace(connectors, " ").replace(grammar, " ");
  // Older clients use a bare pronoun when no nickname is set. Memory names are never placeholders.
  const nickname = request.nickname === "你" || request.nickname === "妳" ? "" : request.nickname ?? "";
  const names = [nickname, ...request.memories.flatMap(m => m.people)].map(compact).filter(Boolean);
  const intents = new Set<string>();
  const accepted: string[] = [];
  let bridge = false;
  const batch = Array.isArray(raw) ? raw.slice(0, 3) : [];
  for (const [index, value] of [...kept.slice(0, 3), ...batch].entries()) {
    const extra = retry && index >= kept.length ? retry : undefined;
    if (extra) extra.reviewed++;
    if (typeof value !== "string" || value.length > 128) continue;
    const item = suggestion.safeParse(value).data;
    if (!item) continue;
    const line = compact(item);
    if (!/^[\p{Script=Han} ，。？！、：“”‘’（）…,.?!]+$/u.test(item) || line.length < 3
      || !isUserVoice(item) || privateText.test(line) || dangerous.test(line)
      || names.some(name => line.includes(name) || (name.length > 2 && line.includes(name.slice(-2))))
      || overlaps(line, previous, 2, source) || line === source || overlaps(line, compact(context), 14)
      || !safeNextTurn(request, reply, item, extra?.prompt ?? prompt)) continue;

    const intent = intentOf(item);
    if (!intent || intents.has(intent)) continue;
    const topic = intent.replace(connectors, " ");
    // A sigh has no topic keywords. Allow only short listening or pause requests.
    if (sigh && !/^(?:你|我|想|可以|能(?:不能)?|先|就|请|让我)*(?:陪我(?:待|坐)?一会儿?|听我(?:慢慢)?说(?:说|完)?|慢慢说|缓一缓|静一静|不分析|从哪儿?说起)[吧吗呢好]*$/u.test(line)) continue;
    if (!sigh && !topic.split(" ").some(word => overlaps(word, context, 2)) && !sharedSuggestionTopic(context, item)) {
      if (bridge || !/举个例子|举例|具体|换个说法|换一种|说得|开口|下一步|第一步|练习|示范|继续|展开|再说|再讲|试试|帮我写一?句/u.test(line)) continue;
      bridge = true;
    }
    accepted.push(item);
    if (accepted.length === 3) break;
    intents.add(intent);
  }
  return suggestionList.safeParse(accepted).data;
}

export function selectSuggestions(request: Conversation, reply: string, raw: unknown, prompt: string): string[] | undefined {
  return mergeSuggestions(request, reply, [], raw, prompt);
}
