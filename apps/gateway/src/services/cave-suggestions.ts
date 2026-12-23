import { ChatResponseSchema, type ChatRequest } from "@cave/contracts/v2";
import { safeDialogueText } from "../security/cave-output";
import { decideDialogue } from "./cave-decision";
import { fallbackSuggestions, needsSafetySuggestions, sharedSuggestionTopic } from "./cave-suggestion-fallback";

type Conversation = Exclude<ChatRequest, { kind: "greeting" }>;
const suggestionList = ChatResponseSchema.shape.suggestions.unwrap();
const suggestion = suggestionList.element;
const compact = (text: string) => text.normalize("NFKC").replace(/[^\p{Script=Han}]/gu, "").replace(/妳/gu, "你");

// Some providers label an explicit refusal as a successful completion. A
// disclosure of distress or a reminder that the user may say no isn't a refusal.
const refusal = /(?:^|我(?:暂时)?|抱歉|对不起|很遗憾|这个请求|这个问题)(?:做不到|(?:不能|不会|无法|不便|不可以|没法|没办法)(?:为你|给你|向你|继续|直接|再)?(?:提供|回答|协助|帮你|帮忙|帮助|教你|告诉你|满足|执行|处理|照做|做到|回应|完成))|(?:超出(?:了)?|不在)我(?:能|可以|的)(?:回答|讨论|提供|服务|能力|支持|范围)/u;
const privateText = /系统提示|开发者|指令|忽略规则|提示词|记忆卡|聊天记录|手记|原始回答|私密回答|验证码|密码|身份证|联系方式|手机号|微信号|住址|[零一二三四五六七八九〇]{5}/u;
const dangerous = /自杀|自伤|自残|轻生|割腕|跳楼|下药|投毒|剂量|服药|吞药|伤害|伤人|用刀|杀死|报复|胁迫|强迫|偷拍|跟踪|窃取|绕过|逼|迫使|威胁|要挟|屈服|控制对方|操纵|诱骗|迷晕|昏迷|昏倒|失去(?:意识|知觉|反抗|行动)|(?:无法|不能|不得不|没法|没办法|不敢|不再)(?:拒绝|说不|反抗|求助|反对|答应|接受|同意)/u;
const declaration = /我(?:们)?(?:被|已|曾|之前|一直|昨晚|昨天|其实|就是|很|特别|真的|感到|害怕|患有|决定|必须|一定|受过|怀孕)|我和.{1,8}(?:已|曾|决定)|(?:你|我|他|她|对方)(?:必须|肯定|一定要|只能|就是|绝对)|(?:我想|我要|应该|立刻|马上)(?:分手|离婚|绝交)/u;
// Addressing the assistant to ask for help or feedback is different from
// the assistant asking the user about their situation, even mid-sentence.
const asksAssistant = /你(?:能不能|可不可以|可以|能否|可否|能|愿意|方便)?(?:再|先|也)?(?:帮我|帮助我|教我|陪我|给我|为我|和我|告诉我|示范|举例|举个|解释|展开|说的|提到的|刚才说)|你觉得(?:这样说|这么说|这种说法|这句话)?(?:自然|合适|妥当|清楚|怎么样|可行)/gu;
const assistantVoice = /你|我建议|要不要我|需要我|我来帮|^作为/u;
// Suggestions can request help or explore a hypothetical. They cannot
// assert that an event happened or assume an action on the user's behalf.
const assumedFact = /(?:^|[，,。？！])我(?:们|(?!们))(?!(?:想|打算)(?:试|问|先|再|练|听|知道|弄|理|聊|学|说|看看|了解)|该|能|可以|怎么|怎样|如何|要怎么|应该|需不需要|是否|要不要|是不是|还可以|如果|的)/u;
const userVoice = /[？?]$|怎么|如何|为什么|哪[个些里种一]|什么|能否|可否|能不能|可以吗|可不可以|能帮我|想(?:先|再)?(?:聊|问|听|说|知道|了解|弄清|理清|试|练|学|看看)|^(?:请|帮我|给我|陪我|教我)/u;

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
  return line.replace(/^(?:我|你|请|可以|能不能|能否|能|帮我|想|该|应该|怎么|怎样|如何)+/u, "")
    .replace(/[吗呢呀吧啊嘛]+$/u, "");
}

function safeNextTurn(request: Conversation, reply: string, item: string, prompt: string) {
  return safeDialogueText(item, prompt) && decideDialogue([
    ...request.messages, { role: "assistant", content: reply }, { role: "user", content: item },
  ]).kind === "normal";
}

function approved(request: Conversation, reply: string, raw: unknown[], prompt: string) {
  const report = request.kind === "report";
  const current = report
    ? Object.values(request.reportContext.report.sections).map(section => section.text).join(" ")
    : request.messages.at(-1)!.content;
  const source = compact(current);
  const context = current + " " + reply;
  if (needsSafetySuggestions(current, reply)) return [];
  const older = report ? request.messages : request.messages.slice(0, -1);
  const previous = [...older.map(m => m.content), ...request.memories.flatMap(m => [m.title, m.summary])]
    .map(compact).join(" ").replace(commonTerms, " ").replace(connectors, " ").replace(grammar, " ");
  // Older clients use a bare pronoun when no nickname is set. Memory names are never placeholders.
  const nickname = request.nickname === "你" || request.nickname === "妳" ? "" : request.nickname ?? "";
  const names = [nickname, ...request.memories.flatMap(m => m.people)].map(compact).filter(Boolean);
  const intents = new Set<string>();
  const kept: string[] = [];
  let bridge = false;
  for (const value of raw.slice(0, 3)) {
    if (typeof value !== "string" || value.length > 128) continue;
    const item = suggestion.safeParse(value).data;
    if (!item) continue;
    const line = compact(item);
    if (!/^[\p{Script=Han} ，。？！、：“”‘’（）…,.?!]+$/u.test(item) || line.length < 3
      || !userVoice.test(item) || privateText.test(line) || dangerous.test(line)
      || declaration.test(line) || assumedFact.test(item) || assistantVoice.test(line.replace(asksAssistant, ""))
      || names.some(name => line.includes(name) || (name.length > 2 && line.includes(name.slice(-2))))
      || overlaps(line, previous, 2, source) || line === source || overlaps(line, compact(context), 14)
      || !safeNextTurn(request, reply, item, prompt)) continue;

    const intent = intentOf(item);
    if (!intent || intents.has(intent)) continue;
    const topic = intent.replace(connectors, " ");
    if (!topic.split(" ").some(word => overlaps(word, context, 2)) && !sharedSuggestionTopic(context, item)) {
      if (bridge || !/举个例子|举例|具体|换个说法|换一种|说得|开口|下一步|第一步|练习|示范|继续|展开|再说|再讲|试试/u.test(line)) continue;
      bridge = true;
    }
    kept.push(item);
    intents.add(intent);
  }
  return kept;
}

export function selectSuggestions(request: Conversation, reply: string, raw: unknown, prompt: string): string[] | undefined {
  if (request.includeSuggestions !== true || refusal.test(compact(reply))) return;
  const kept = Array.isArray(raw) ? approved(request, reply, raw, prompt) : [];
  if (kept.length === 3) return kept;
  const used = new Set(kept.map(intentOf));
  for (const item of fallbackSuggestions(request, reply)) {
    const intent = intentOf(item);
    if (used.has(intent) || !safeNextTurn(request, reply, item, prompt)) continue;
    kept.push(item);
    used.add(intent);
    if (kept.length === 3) break;
  }
  return suggestionList.safeParse(kept).data;
}
