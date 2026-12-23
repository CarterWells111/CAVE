import {
  MemoryMutationSchema, MemoryProposalSchema, MemoryReferenceSchema,
  type MemoryCard, type MemoryContext, type MemoryMutation, type MemoryProposal,
} from "@cave/contracts/v2";
import { createDraftScorer, createEventScorer, normalizeText } from "./matching";
import { eligibleCards, matchesSnapshot } from "./retrieval";

type MutationInput = {
  accountId: string;
  cards: readonly MemoryCard[];
  sent: readonly MemoryContext[];
  proposal: MemoryProposal;
  userText: string;
  createId: () => string;
};

const uncertain = /假如|如果|假设|也许|可能|猜测|推测|似乎|大概|据说|听说|或许|好像|是不是|会不会|是否|能否|可否|要不要|该不该|应不应该|想不想|能不能|犹豫|考虑中|还在考虑|尚未决定/u;
const negative = /不|没|拒绝|取消|未|禁止|并非|否认|停止|放弃|避免/u;
const enduring = /每[天年月周晚]|一直|经常|长期|以后|习惯|偏好|喜欢|希望|需要|不想|决定|约定|约好|开始|结束|拒绝|记住/u;
// Check the whole turn before selecting a fact. Bare 不 only negates an
// adjacent storage action, never a preference elsewhere in the message.
function optOut(text: string): boolean {
  const direct = /不(?:再|予|做|作|要再)?(?:记录|记住|记下|记入|保存|存档|存储|存下|保留|收录|留档|留痕|写入记忆)/u;
  const refusal = /(?:不(?:想|要|用|许|能|准|希望|同意|允许|愿意|接受|授权|需要)|别|禁止|拒绝|无需|勿|停止).{0,24}(?:记|存|保留|收录|留档|留痕|写入|建卡)/u;
  const withdrawal = /(?:撤回|撤销|取消|关闭|删除|清除).{0,12}(?:授权|记忆|记录|保存)|忘掉|忘记这|保密|仅限本次对话/u;
  return direct.test(text) || refusal.test(text) || withdrawal.test(text);
}
const credential = /密码|口令|验证码|密钥|身份证|银行卡|护照号|password|passcode|apikey|accesstoken|bearer/iu;

// These checks apply only to optional storage. A later sentence can still be
// part of a quote, hypothetical, or disclosure introduced in a previous one.
const indirect = /["'“”‘’「」『』]|(?:^|\n)\s*>|假如|如果|假设|假使|要是|比方|举例|举个例子|例如|翻译|转述|原话|引用|台词|虚构|扮演|小说|猜测|推测|推断|告诉我|听说|说[：:,，]|(?:他说|她说|[别他]人说|朋友说)/u;
const minor = /未成年|未满|(?:不满|不到|没满)(?:18|十八)|小时候|小時候|小学|初中|高中|中学生|儿时|童年|(?:^|[^\d一二三四五六七八九十])(?:1[0-7]|\d|十[一二三四五六七]?|[一二三四五六七八九])[岁歲]/u;
const statedAge = /(?:我(?:今年|现在|才|只有|刚满)?|今年)(?:1[0-7]|\d|十[一二三四五六七]?|[一二三四五六七八九])(?:$|[\s，,。！？!?了])/u;
// Age may have been mentioned in a different turn. Do not fetch prior
// conversations to decide whether to retain a disclosure of sexual abuse.
const abuse = /性侵|性虐|性骚扰|性剥削|猥亵|强奸|强暴|侵犯了我|(?:被|遭).{0,12}侵犯|裸照|私密(?:照|影|视频|部位)|(?:被迫|强迫|强行|胁迫|逼|威胁|强制).{0,24}(?:拍|发图|脱衣|摸|亲吻|性交|性行为|发生关系|上床|做爱)/u;

export function canExtractMemory(text: string) {
  if (!text.trim() || text.length > 2000) return false;
  const raw = text.normalize("NFKC");
  const normalized = normalizeText(raw);
  return !optOut(normalized) && !/共同报告|双人报告|房间答案/u.test(normalized) && !credential.test(normalized)
    && !indirect.test(raw) && !statedAge.test(raw) && !minor.test(normalized) && !abuse.test(normalized);
}

// Keep numbers atomic: 1.5, 15 and 5 must never be interchangeable evidence.
function tokens(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().replace(/[与跟]/gu, "和").match(/\d+(?:\.\d+)?|[\p{L}\p{N}]/gu) ?? [];
}

function pairs(text: string) {
  const words = tokens(text);
  return new Set(words.slice(1).map((word, i) => words[i] + ":" + word));
}

// Allow shortening, never moving a subject or borrowing a negation from another clause.
function supported(text: string, fact: string) {
  if (uncertain.test(text) || /[？?]/u.test(text) || negative.test(fact) !== negative.test(text)) return false;
  const evidence = tokens(fact);
  const words = tokens(text);
  let cursor = 0;
  return words.length > 1 && words.every(word => {
    const index = evidence.indexOf(word, cursor);
    if (index === -1) return false;
    cursor = index + 1;
    return true;
  });
}

function factKey(text: string) {
  return tokens(text).join(":");
}

function statementClause(text: string) {
  return text.trim().replace(/^(?:现在|最近|今天|昨天|目前|平时|其实|一直|这周|每周|每天|请记住|请帮我记住|帮我记住)+(?=我)/u, "")
    .replace(/(每(?:天|晚|日|周|星期|月|年))固定/gu, "$1");
}

function ownStatement(part: string, revision: string, entry: string) {
  // Require an explicit first-person action. A possessive 我 (我表姐…)
  // or a delegated decision cannot supply the actor of a personal memory.
  const clause = statementClause(part);
  if (!/^我(?:[和与跟们]|每|不|没|在|想要|希望|需要|决定|约好|约定|开始|结束|喜欢|偏好|习惯|拒绝|一直|经常|长期|以后|准备|计划|报名|参加)/u.test(clause)) return false;
  if (/让|叫|劝|要求|建议|拜托|委托|希望.{0,8}(?:他|她|别人)/u.test(part)) return false;
  // One field must match the clause from its start, allowing omission of
  // 我 alone. A shorter timeline note must be a contiguous part of it.
  const source = factKey(clause) + ":";
  const detail = factKey(statementClause(revision)) + ":";
  const note = factKey(statementClause(entry)) + ":";
  const anchored = (value: string) => source.startsWith(value) || source.startsWith("我:" + value);
  return (anchored(detail) && (":" + detail).includes(":" + note))
    || (anchored(note) && (":" + note).includes(":" + detail));
}

function supportingFact(text: string, summary: string, entry: string, people: string[], target?: MemoryCard) {
  if (!canExtractMemory(text)) return;
  // Existing text may be retained verbatim, but cannot supply words for the change.
  const clauses = (s: string) => s.split(/[。！？!?；;，,\n]/u).filter(part => part.trim());
  const previous = target?.summary ?? "";
  const retained = new Set(clauses(previous).map(factKey));
  const revised = clauses(summary).filter(part => !retained.has(factKey(part))).join("");
  // A correction supersedes earlier statements, including when its replacement
  // is too brief to verify. Never fall back to the retracted version.
  const latest = text.split(/更正|纠正|说错了|记错了|口误|准确地说/u).at(-1) ?? "";
  const facts = (latest.match(/[^。！？!?\n]+[？?]?/gu) ?? [])
    .filter(part => !uncertain.test(part) && !/[?？]|[吗呢吧]\s*$/u.test(part))
    .flatMap(part => clauses(part.replace(/的?不是[^，,。]+[，,]\s*(?:而)?是/gu, "")))
    .flatMap(part => part.split(/但是?|不过|然而|而且|另外|同时/u));
  if (target) {
    // A short timeline note can omit the subject only when it is contained
    // in the grounded revision (and vice versa). Never borrow a prior clause.
    const matches = (part: string) => createEventScorer(part, people)(target) > 0;
    const summaryMatches = matches(revised);
    const entryMatches = matches(entry);
    if (!(summaryMatches && entryMatches || summaryMatches && supported(entry, revised)
      || entryMatches && supported(revised, entry))) return;
    if (new Set(facts.filter(matches).map(factKey)).size !== 1) return;
  }
  const next = pairs(revised);
  const change = pairs(entry);
  const known = new Set([previous, ...people].flatMap(value => [...pairs(value)]));
  return facts.find(fact => ownStatement(fact, revised, entry) && supported(revised, fact) && supported(entry, fact) && [...pairs(fact)].some(pair =>
      !/[我的是了和跟与]/u.test(pair) && next.has(pair) && change.has(pair) && !known.has(pair)));
}

/** Call only for an active account's ordinary chat, with a fresh card list and the exact sent snapshot. */
export function planMemoryMutation({ accountId, cards, sent, proposal, userText, createId }: MutationInput): MemoryMutation | null {
  if (!MemoryReferenceSchema.shape.id.safeParse(accountId).success || sent.length > 10) return null;
  const parsed = MemoryProposalSchema.safeParse(proposal);
  if (!parsed.success) return null;
  const available = eligibleCards(accountId, cards);
  const approved = new Map<string, MemoryCard>();
  for (const context of sent) {
    const card = available.find(candidate => candidate.id === context.id);
    // Even a create may have borrowed facts from another sent overview.
    if (!card || approved.has(card.id) || !matchesSnapshot(card, context)) return null;
    approved.set(card.id, card);
  }
  const people = available.flatMap(card => card.people);
  const item = parsed.data;
  const idInUse = (id: string) => cards.some(card => card?.id?.toLowerCase() === id.toLowerCase());
  if (item.kind === "create") {
    const { title, summary, people: names, timeline } = item.draft;
    const [entry] = timeline;
    if (!entry || timeline.length !== 1 || idInUse(entry.id)) return null;
    const fact = supportingFact(userText, summary, entry.content, names);
    if (!fact || !supported(title, fact)) return null;
    const source = normalizeText(fact);
    if (source.length < 4 || /^(?:你好|谢谢|好的|早安|晚安|知道了|明白了|没事|哈哈|嗯|啊|呀|啦|哦)+$/u.test(source)) return null;
    if (!enduring.test(fact) && (source.length < 9 || (!names.length && !source.includes("我")))) return null;
    const normalizedNames = new Set(names.map(normalizeText));
    if (normalizedNames.has("") || normalizedNames.size !== names.length || names.some(name => !source.includes(normalizeText(name)))) return null;
    const match = createDraftScorer(fact, people, names);
    if (!match || available.some(card => match(card) || factKey(card.summary) === factKey(summary))) return null;
    const id = createId();
    if (!MemoryReferenceSchema.shape.id.safeParse(id).success || idInUse(id) || id.toLowerCase() === entry.id.toLowerCase()) return null;
    return { kind: "create", id, baseVersion: 0, aiEnabled: true, draft: item.draft };
  }

  const card = approved.get(item.id);
  if (!card || card.version !== item.baseVersion || idInUse(item.entry.id)) return null;
  const fact = supportingFact(userText, item.summary, item.entry.content, card.people, card);
  if (!fact) return null;
  const match = createEventScorer(fact, people);
  const score = match(card);
  if (!score || available.some(other => other.id !== card.id && match(other) >= score)) return null;
  if (card.timeline.some(entry => factKey(entry.content) === factKey(item.entry.content))) return null;

  const { title, category, people: names, timeline } = card;
  const result = MemoryMutationSchema.safeParse({
    kind: "update", id: card.id, baseVersion: card.version,
    draft: { title, category, people: names, summary: item.summary, timeline: [...timeline, item.entry] },
  });
  return result.success ? result.data : null;
}
