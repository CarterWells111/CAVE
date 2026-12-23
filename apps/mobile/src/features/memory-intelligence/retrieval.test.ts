import { MemoryContextSchema, type MemoryCard, type MemoryReference } from "@cave/contracts/v2";
import { caveV2Examples } from "@cave/contracts/v2/examples";
import { eventScore } from "./matching";
import { filterMemoryReferences, selectMemoryContext } from "./retrieval";

const accountId = "11111111-1111-4111-8111-111111111111";
const otherAccount = "22222222-2222-4222-8222-222222222222";
function card(n = 1, changes: Partial<MemoryCard> = {}): MemoryCard {
  return {
    id: `abcdef01-1111-4111-8111-${String(n).padStart(12, "0")}`,
    ownerAccountId: accountId, aiEnabled: true, version: 2,
    createdAt: "2025-01-02T01:00:00Z", updatedAt: "2025-01-02T01:00:00Z",
    title: "和小河的陶艺课", summary: "小河约我周末上陶艺课。", category: "experiences", people: ["小河"],
    timeline: [{ id: "33333333-3333-4333-8333-333333333333", date: "2025-01-02", content: "具体上课地点" }],
    ...changes,
  };
}
const text = "最近又跟小河去了陶艺课。";
const select = (cards: readonly MemoryCard[], question = text) => selectMemoryContext({ accountId, cards, text: question });

test("recalls the original v2 overview by a unique short name and the same event only", () => {
  const source = caveV2Examples.syncResponse.changes[0];
  if (!source || !("summary" in source)) throw new Error("Expected the v2 sample card");
  const cards = [source, { ...card(2), ownerAccountId: source.ownerAccountId, people: source.people,
    summary: "小雨约我参加陶艺课。", title: "陶艺课" }];
  const lookup = (text: string) => selectMemoryContext({ accountId: source.ownerAccountId, cards, text });
  expect(lookup(source.summary)).toEqual(caveV2Examples.chatRequest.memories);
  expect(lookup("和朋友小雨晚间散步")).toEqual(caveV2Examples.chatRequest.memories);
  expect(lookup("和小雨参加陶艺课").map(item => item.id)).toEqual([cards[1]?.id]);
  for (const input of [
    "小雨", "朋友小雨", "和小雨说好去爬山", "我和小雨的滑雪课", "和小雨晚间看电影",
    "同事小雨晚间散步", "同事 小雨晚间散步", "男朋友小雨晚间散步", "王小雨晚间散步",
  ]) {
    expect(lookup(input)).toEqual([]);
  }
});

test("resolves the v2 short name only at a person boundary with event evidence", () => {
  const source = caveV2Examples.syncResponse.changes[0];
  if (!source || !("summary" in source)) throw new Error("Expected the v2 sample card");
  const lookup = (text: string) => selectMemoryContext({ accountId: source.ownerAccountId, cards: [source], text });
  for (const input of [source.summary, caveV2Examples.chatRequest.messages[0]!.content, "我和小雨散步"]) {
    expect(lookup(input)).toEqual(caveV2Examples.chatRequest.memories);
  }
  for (const input of [
    "我和小雨晴散步", "我和同事的小雨散步", "我和同事：小雨散步", "和同事（小雨）散步",
    "我和小雨的姐姐散步", "和小雨约定安静上课", "我和同事 的 小雨散步",
  ]) expect({ input, matches: lookup(input) }).toEqual({ input, matches: [] });
});

test("never resolves a short name across distinct eligible identities or through denied cards", () => {
  const friend = card(1, { people: ["朋友小河"] });
  expect(select([card()], "我和同事小河上陶艺课")).toEqual([]);
  for (const person of ["同事小河", "小河"]) {
    const other = card(2, { people: [person] });
    expect(select([friend, other])).toEqual([]);
    expect(select([other, friend])).toEqual([]);
    expect(select([friend, other], "和朋友小河上陶艺课").map(item => item.id)).toEqual([friend.id]);
  }
  for (const denied of [{ ...friend, aiEnabled: false }, { ...friend, ownerAccountId: otherAccount }]) {
    Object.defineProperty(denied, "people", { get() { throw new Error("private person accessed"); } });
    expect(select([denied])).toEqual([]);
    expect(select([denied, card(2, { people: ["同事小河"] })]).map(item => item.id)).toEqual([card(2).id]);
  }
});

test("rejects denied, foreign, deleted and conflicting copies before touching any private fields", () => {
  const hidden = (record: MemoryCard) => Object.defineProperty(record, "summary", {
    get() { throw new Error("private content accessed"); },
  });
  const deleted = { ...card(4), deletedAt: "2025-01-03T01:00:00Z" };
  const conflicting = hidden(card(5));
  const revoked = hidden(card(5, { id: conflicting.id.toUpperCase(), aiEnabled: false }));
  const tombstone = { id: card(6).id, ownerAccountId: accountId, version: 3, deletedAt: deleted.deletedAt };
  const invalid = card(7, { version: 0 });
  expect(select([
    card(), hidden(card(2, { aiEnabled: false })), hidden(card(3, { ownerAccountId: otherAccount })),
    hidden(deleted), conflicting, revoked, tombstone as unknown as MemoryCard, hidden(card(6)), invalid,
  ]).map(item => item.id)).toEqual([card().id]);
  expect(select([revoked, conflicting])).toEqual([]);
});

test("sends a detached, strict overview without timeline, owner or storage fields", () => {
  const source = card();
  const [context] = select([source]);
  expect(MemoryContextSchema.parse(context)).toEqual({
    id: source.id, version: source.version, aiEnabled: true,
    title: source.title, category: source.category, summary: source.summary, people: ["小河"],
  });
  source.people[0] = "小树";
  expect(context?.people).toEqual(["小河"]);
  expect(select([card()], "我和小河具体上课地点在哪？")).toEqual([]);
});

test("requires both the right person and an event, with no person-only or relationship expansion", () => {
  const otherPerson = card(2, { title: "和小叶的陶艺课", people: ["小叶"], summary: "跟小叶一起学陶艺。" });
  const otherEvent = card(3, { title: "和小河的滑雪课", summary: "小河约我周末去滑雪。" });
  const group = card(4, { people: ["小叶", "小河"] });
  const cards = [otherPerson, otherEvent, group, card()];
  expect(select(cards).map(item => item.id)).toEqual([card().id]);
  for (const question of ["小河", "上次跟小河一起", "最近和小河打算周末一起去爬山", "小山的陶艺课", "陶艺课", "你好", "  "]) {
    expect(select(cards, question)).toEqual([]);
  }
  expect(select([otherPerson, card(1, { aiEnabled: false })])).toEqual([]);
});

test.each([
  ["每周六上陶艺课", "决定每周参加摄影培训"],
  ["每周三晚上报名陶艺班", "每周三晚上报名摄影班"],
  ["参加陶艺培训", "参加摄影培训"],
  ["每天早上练习陶艺", "每天早上练习摄影"],
  ["每个月一起上陶艺课", "每个月一起上摄影课"],
  ["每周上三次陶艺课", "每周上三次摄影课"],
])("does not treat shared timing or activities as event identity (%s)", (oldPlan, otherPlan) => {
  const original = card(1, { title: "陶艺课", summary: "我和小雨" + oldPlan, people: ["小雨"] });
  const other = card(2, { title: "摄影课", summary: "我和小雨" + otherPlan, people: ["小雨"] });
  const query = "我和小雨" + otherPlan + "。";
  expect(select([original], query)).toEqual([]);
  expect(select([original, other], query).map(item => item.id)).toEqual([other.id]);
  expect(select([original, other], "我和小雨的陶艺课改到每周日。").map(item => item.id)).toEqual([original.id]);
});

test("uses local paraphrases while distinguishing reasons and names", () => {
  const event = { title: "妈妈催婚引发的争执", summary: "和妈妈吵架了。", people: ["妈妈"] };
  expect(eventScore("我又跟妈妈因为催婚拌嘴了", event)).toBeGreaterThan(0);
  expect(eventScore("我又跟妈妈因为家务拌嘴了", event)).toBe(0);
  expect(eventScore("我跟姐姐因为催婚拌嘴了", event, ["妈妈", "姐姐"])).toBe(0);
  expect(eventScore("跟Joanne离职了", { title: "Ann 辞职", people: ["Ann"], summary: "辞职" })).toBe(0);
  expect(select([card(1, { title: "睡眠问题", summary: "经常失眠", people: [] })], "我又睡不着了")).toHaveLength(1);
  expect(select([card(1, { title: "职业变化", summary: "准备辞职", people: [] })], "我决定离职了")).toHaveLength(1);
});

test("orders by evidence, then actual update time and stable id, and bounds complete cards", () => {
  const newer = { updatedAt: "2025-01-03T00:00:00Z" };
  const weaker = card(6, { ...newer, title: "周末安排" });
  const records = [weaker, card(3), card(2), card(4), card(5, newer), card(1)];
  const expected = [5, 1, 2, 3].map(i => card(i).id);
  expect(select(records).map(item => item.id)).toEqual(expected);
  expect(select([...records].reverse()).map(item => item.id)).toEqual(expected);
  const full = "文".repeat(2000);
  const result = select([card(1, { summary: full }), card(2, { summary: full }), card(3)]);
  expect(result.map(item => item.id)).toEqual([card(1).id, card(3).id]);
  expect(result[0]?.summary).toBe(full);
});

test("allows only current, previously sent references and rechecks the snapshot after async changes", () => {
  const original = card();
  const sent = select([original]);
  const reference = { id: original.id, version: original.version };
  const check = (cards: MemoryCard[], references: MemoryReference[] = [reference]) =>
    filterMemoryReferences({ accountId, cards, sent, references });
  expect(check([original, card(2)], [
    { ...reference, version: 1 }, { ...reference, id: card(2).id }, reference, reference,
  ])).toEqual([reference]);
  for (const cards of [
    [], [card(1, { aiEnabled: false })], [card(1, { version: 3 })], [card(1, { ownerAccountId: otherAccount })],
    [card(1, { title: "人工修改" })], [card(1, { summary: "人工更正" })], [card(1, { people: ["小树"] })],
  ]) expect(check(cards)).toEqual([]);
  expect(filterMemoryReferences({ accountId, sent: [], references: [reference], cards: [original] })).toEqual([]);
});
