import type { MemoryContext } from "@cave/contracts/v2";

type EventOverview = Pick<MemoryContext, "title" | "summary" | "people">;

export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

// Break phrases at conversational filler instead of joining unrelated fragments.
const FILLER = /怎么|怎样|如何|什么|为什么|想起|想聊|聊聊|一下|看看|记得|记忆|之前|刚才|最近|现在|已经|还是|上次|这次|那次|今天|昨天|明天|周末|上周|下周|这周|时候|一直|一起|开始|准备|打算|决定|可能|感觉|觉得|因为|所以|关于|还有|知道|事情|自己|我们|他们|她们|这个|那个|经常|继续|约好|需要|第一次|[我你他她和跟与的了又在是想很吗呢啊吧也都还再就]/gu;
// Split before forming n-grams so even fragments spanning a shared schedule
// and action (e.g. “周三报名”) cannot identify an event on their own.
const SCHEDULE = /(?:每个?|上|下|这)?(?:周|星期|礼拜)[一二三四五六日天末]|每个?(?:周|星期|礼拜|天|日|晚|月|年)|[一二两三四五六七八九十]+次|早上|上午|中午|下午|傍晚|晚上|晚间|夜间|定期|固定/gu;
const ACTIVITY = /报名|参加|参与|练习|培训|课程|上课|学习|训练|安排|改到|改成|计划|活动|说好|约定/gu;
const ENGLISH_FILLER = new Set(
  "and are about for from have how can could this that the with you your was what when now every daily weekly monthly practice attend class course training".split(" "),
);

function terms(text: string): Set<string> {
  const normalized = text
    .replace(/吵架|吵了一架|拌嘴|争执|争论/gu, "争吵")
    .replace(/睡不着|睡不著|入睡困难/gu, "失眠")
    .replace(/月经|大姨妈|例假/gu, "经期")
    .replace(/辞职|辞了职/gu, "离职")
    .replace(/看心理医生|心理咨询/gu, "心理咨询")
    .replace(SCHEDULE, " ")
    .replace(ACTIVITY, " ")
    .replace(FILLER, " ");
  const result = new Set<string>();
  for (const word of normalized.match(/[\p{Script=Han}]{2,}|[a-z]{3,}/gu) ?? []) {
    if (/^[a-z]/u.test(word)) {
      if (!ENGLISH_FILLER.has(word)) result.add(word);
      continue;
    }
    const chars = Array.from(word);
    for (let i = 0; i + 1 < chars.length; i++) {
      result.add(chars.slice(i, i + 2).join(""));
      if (i + 2 < chars.length) result.add(chars.slice(i, i + 3).join(""));
    }
  }
  return result;
}

function canonical(text: string): string {
  return text.normalize("NFKC").trim().toLowerCase();
}

// Match longer names first. A person's name (or role) is a constraint, never
// evidence for an event in its own right. Avoid e.g. finding Ann inside Joanne.
function removePerson(text: string, name: string): string {
  if (/^[a-z]+$/u.test(name)) return text.replace(/[a-z]+/gu, word => word === name ? " " : word);
  return text.split(name).join(" ");
}

// Only strip explicit role labels. Never infer a nickname from an arbitrary suffix.
function shortName(name: string) {
  return /^(?:朋友|同事|同学|室友|同桌|闺蜜|伴侣|男朋友|女朋友|邻居)([\p{Script=Han}]{2,4})$/u.exec(name)?.[1];
}

const RELATION = /朋友|同事|同学|室友|同桌|闺蜜|伴侣|邻居|同伴|同僚|老师|同乡|亲戚|家人|父母|父亲|母亲|爸爸|妈妈|姐姐|哥哥|妹妹|弟弟|男友|女友|对象|丈夫|妻子|老婆|老公/u;
const BEFORE_NAME = new RegExp("(?:" + RELATION.source + ")$", "u");
const AFTER_NAME = new RegExp("^(?:男朋友|女朋友|" + RELATION.source + ")", "u");
const NAME_SEPARATOR = new RegExp("^(?:[去上]|" + [FILLER, SCHEDULE, ACTIVITY].map(pattern => pattern.source).join("|") + ")", "u");

// Reject a conflicting role even across punctuation. A word joined directly
// to a name must be a grammatical cue or the start of this event's vocabulary.
function hasNameBoundary(text: string, name: string, joined: Set<string>) {
  if (!/^\p{Script=Han}+$/u.test(name)) return true;
  for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + name.length)) {
    const prefix = text.slice(0, i).trimEnd();
    if (prefix && !/[\p{P}和跟与给向找问对见的了是说]$/u.test(prefix)) return false;
    if (BEFORE_NAME.test(prefix.replace(/[\p{P}\s的]+$/u, ""))) return false;
    const rest = text.slice(i + name.length);
    if (AFTER_NAME.test(rest.replace(/^[\p{P}\s的]+/u, ""))) return false;
    if (/^\p{Script=Han}/u.test(rest) && !NAME_SEPARATOR.test(rest)) {
      joined.add(rest.slice(0, 2));
    }
  }
  return true;
}

// Resolve draft participants against the same authorized identities as retrieval.
// A proposal can introduce a new name, but cannot redefine a known short name.
export function createDraftScorer(text: string, knownPeople: readonly string[], proposed?: readonly string[]) {
  let question = canonical(text);
  const mentioned = new Set<string>();
  const joined = new Set<string>();
  const names = new Set(knownPeople.map(canonical).filter(Boolean));
  const identities = new Map<string, string | null>();
  for (const name of names) {
    const short = shortName(name);
    for (const key of short ? [name, short] : [name]) {
      identities.set(key, identities.has(key) ? null : name);
    }
  }
  const participants = new Set<string>();
  for (const label of proposed ?? []) {
    const key = canonical(label);
    if (!identities.has(key)) identities.set(key, key);
    const name = identities.get(key);
    if (!name || participants.has(name)) return null;
    participants.add(name);
  }
  for (const key of [...identities.keys()].sort((a, b) => b.length - a.length)) {
    const rest = removePerson(question, key);
    if (rest === question) continue;
    const name = identities.get(key);
    if (!name || !hasNameBoundary(question, key, joined)) return null;
    mentioned.add(name);
    question = rest;
  }
  if (proposed && (participants.size !== mentioned.size || [...mentioned].some(name => !participants.has(name)))) return null;
  const query = terms(question);

  return (event: EventOverview): number => {
    const people = new Set(event.people.map(canonical));
    if (!query.size || mentioned.size !== people.size || [...mentioned].some(name => !people.has(name))) return 0;
    let title = canonical(event.title);
    let summary = canonical(event.summary);
    for (const person of mentioned) {
      title = removePerson(title, person);
      summary = removePerson(summary, person);
      const short = shortName(person);
      if (short) {
        title = removePerson(title, short);
        summary = removePerson(summary, short);
      }
    }
    const heading = terms(title);
    const body = terms(summary);
    // A missing boundary cue can veto a read, but must not bypass duplicate detection.
    if (!proposed) for (const term of joined) if (!heading.has(term) && !body.has(term)) return 0;
    let score = 0;
    for (const word of query) {
      if (!heading.has(word) && !body.has(word)) continue;
      // A shared reaction alone cannot connect two different incidents.
      if (word === "安静" && mentioned.size > 0) continue;
      if (query.size > 1 && /^(?:争吵|紧张|焦虑|生气|难过|担心|害怕|开心|压力)$/u.test(word)) continue;
      const weight = word.length > 2 ? 3 : 1;
      score += heading.has(word) ? weight * 3 : weight;
    }
    return score >= 2 || mentioned.size > 0 || query.size === 1 ? score : 0;
  };
}

export function createEventScorer(text: string, knownPeople: readonly string[]) {
  return createDraftScorer(text, knownPeople) ?? (() => 0);
}

export function eventScore(text: string, event: EventOverview, knownPeople: readonly string[] = []): number {
  return createEventScorer(text, [...knownPeople, ...event.people])(event);
}
