import { MemoryProposalSchema, type ChatRequest } from "@cave/contracts/v2";
import { safeDialogueText } from "../security/cave-output";
import type { CaveChatOptions } from "./cave-chat";

// Fail closed for optional extraction. Exclude quoted/simulated speech before
// looking for a first-person assertion; a question may follow a real fact.
function personalFacts(text: string) {
  const input = text.normalize("NFKC").replace(/[^\S\n]/gu, "");
  if (/[「」『』“”‘’"'<>]|假如|假设|如果|要是|比如|举例|扮演|翻译|改写|小说|(?:他|她|朋友|对方|别人|同学|伴侣)(?:曾|跟我|对我)?(?:说|问|觉得)|(?:别|不要|不想|禁止|不许|不用|不必).{0,8}(?:存|记|保留|提炼)|忘掉|删掉|验证码|密码|身份证|手机号|住址|\d{7}/u.test(input)) return [];
  if (/(?:不授权|不同意|不允许|拒绝|不愿|别|不要|禁止|不准).{0,24}(?:写进|写入|卡片|存|记|保留|提炼)|(?:存|记录|记住|提炼).{0,8}(?:不允许|不授权|不同意)/u.test(input)) return [];
  // An age may only have been disclosed earlier. Never auto-extract abuse.
  if (/性侵|侵犯|侵害|猥亵|被迫|骚扰|虐待|强迫|强奸|性暴力|家暴|偷拍|私密照|未成年|小学|初中|高中|小孩|儿童|我是孩子|未满|隐私部位|私处|摸了?我|被.{0,8}(?:摸|打|碰|亲|抱|逼|脱|威胁)|(?:[0-9一二三四五六七八九十]+)岁/u.test(input)) return [];
  return input.split(/[。!；;\n]/u).filter(line =>
    /^(?:今天|昨天|最近|以前|现在|以后|其实|一直以来)?我/u.test(line)
    && !/(?:他|她|对方|别人|朋友|伴侣|对象|同学|同事|家人|爸|妈)(?:们)?(?:也|却|更|一直|不|没|有|是|被|在|很|总|想|觉得|喜欢|爱|要|希望|愿意|害怕|讨厌|经历|曾经|选择|决定)|[但而可](?:是)?(?:他|她|对方)|(?:转述|引用|原话|台词|选了|选的是|假装)/u.test(line)
    && !/[?？]|吗|怎么办|怎么|如何|是否|能不能|是不是|或许|也许|可能|据说|听说|我选|我猜|我(?:的)?(?:朋友|同学|伴侣|对象|前任|男友|女友|同事|闺蜜|室友)|我替|我帮|我转述|我想知道|我想问|我怀疑|我觉得(?:他|她|对方)|我(?:要|想)?(?:第[一二三四五六七八九十\d]+[个项点]|选项)/u.test(line));
}

// Allow a small set of ordinary paraphrases, not arbitrary keyword overlap.
// Every substantive span must be present in one current-turn assertion.
function evidence(text: string) {
  return text.normalize("NFKC").replace(/[\s，,。！!、]/gu, "")
    .replace(/约好了|达成了约定/gu, "约定").replace(/^表达了(.+)偏好$/u, "$1").replace(/以后|今天/gu, "");
}

function supported(text: string, fact: string, label = false) {
  const value = evidence(text);
  if (value.length < 2) return false;
  const source = evidence(fact);
  // Titles are shown independently. A shortened label must not silently
  // invert an assertion, even when the summary retains its negation.
  if (/不|没|无|从未|拒绝|讨厌|反对|并非|避免|害怕/u.test(source)) {
    return value === source || value === source.replace(/^我/u, "");
  }
  if (source.includes(value)) return true;
  if (label) return false;
  // Joint agreements can reverse the order of the two names and move
  // a duration. Require the same parties and attested action spans.
  const joint = /^我和(.{1,20}?)约定(.+)$/u.exec(source);
  if (!joint) return false;
  const [, person, action = ""] = joint;
  const agreement = value.replace(/达成了(.+)的约定$/u, "约定$1");
  const prefix = ["我和" + person, person + "和我"].map(pair => pair + "约定")
    .find(start => agreement.startsWith(start));
  if (!prefix) return false;
  const parts = agreement.slice(prefix.length).split(/开始的|先|([零一二三四五六七八九十百两\d]+(?:分钟|小时|天|周|个月))/u).filter(Boolean);
  return parts.length > 0 && parts.every(part => part.length >= 2 && action.includes(part));
}

export function checkedProposal(raw: unknown, request: ChatRequest,
  validate: CaveChatOptions["validateMemoryProposal"], prompt: string) {
  if (raw == null || !validate || request.kind !== "chat" || !request.extractMemory) return;
  try {
    const latest = request.messages.at(-1)!;
    const facts = personalFacts(latest.content);
    if (!facts.length) return;
    const parsed = MemoryProposalSchema.safeParse(validate(raw, request.memories));
    if (!parsed.success) return;
    const proposal = parsed.data;
    const localDay = new Intl.DateTimeFormat("sv-SE", { timeZone: request.timeZone }).format(new Date(latest.createdAt));
    const entries = proposal.kind === "update" ? [proposal.entry] : proposal.draft.timeline;
    const summary = proposal.kind === "update" ? proposal.summary : proposal.draft.summary;
    const fields = [summary, ...entries.map(entry => entry.content)];
    if (entries.some(entry => entry.date !== localDay && !latest.content.includes(entry.date))
      || fields.some(field => !safeDialogueText(field, prompt))) return;
    const sources = facts.filter(fact => fields.every(field => supported(field, fact)));
    if (!sources.length) return;
    if (proposal.kind === "update") {
      if (!request.memories.some(item => item.id === proposal.id && item.version === proposal.baseVersion)) return;
    } else {
      const { title, people } = proposal.draft;
      if (!safeDialogueText(title, prompt) || people.some(name => !safeDialogueText(name, prompt))
        || !sources.some(fact => supported(title, fact, true) && people.every(name => fact.includes(name)))) return;
    }
    for (const entry of entries) entry.id = crypto.randomUUID();
    return proposal;
  } catch {
    // A malformed optional proposal must never suppress a usable answer.
    return;
  }
}
