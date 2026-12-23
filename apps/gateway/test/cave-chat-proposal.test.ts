import { caveV2Examples } from "@cave/contracts/v2/examples";
import { expect, it } from "vitest";
import { validateMemoryProposal } from "../src/memory-intelligence";
import { checkedProposal } from "../src/services/cave-chat-proposal";

const chat = caveV2Examples.chatRequest;
const fact = "我希望提前沟通";
const draft = {
  title: "提前沟通", category: "boundaries", summary: fact, people: [],
  timeline: [{ date: "2026-05-01", content: fact }],
};
function check(content: string, changes: Record<string, unknown> = {}) {
  return checkedProposal({ kind: "create", draft: { ...draft, ...changes } }, {
    ...chat, kind: "chat", messages: [{ ...chat.messages[0]!, content }],
  }, validateMemoryProposal, "规则");
}

it("allows a new first-person assertion with a separate follow-up", () => {
  expect(check(fact + "。怎么开口？")).toMatchObject({ kind: "create", draft });
});
it.each([
  ["我不愿意亲密接触", "愿意亲密接触"],
  ["我喜欢独处但他喜欢交友", "他喜欢交友"],
  ["我很内向。她喜欢聚会", "她喜欢聚会"],
  ["我是小孩，叔叔摸了我", "我是小孩，叔叔摸了我"],
  ["我被大人摸了隐私部位", "我被大人摸了隐私部位"],
  ["我希望你别把这件事写进卡片", "我希望你别把这件事写进卡片"],
  ["我喜欢独处，我不授权保存", "我喜欢独处，我不授权保存"],
])("rejects a misleading title even with a verbatim summary: %s", (content, title) => {
  expect(check(content, { title, summary: content, timeline: [{ date: "2026-05-01", content }] })).toBeUndefined();
});
it("preserves an explicitly negated personal boundary", () => {
  const content = "我不愿意亲密接触";
  expect(check(content, { title: "不愿意亲密接触", summary: content, timeline: [{ date: "2026-05-01", content }] }))
    .toMatchObject({ kind: "create" });
});
it.each([
  "如果我希望提前沟通呢？", "朋友说我希望提前沟通", "他问：“我希望提前沟通”是什么意思？",
  "我不希望提前沟通", "我希望提前沟通。不要记录", "我希望提前沟通。之前被侵犯过。",
  "我选提前沟通", "希望提前沟通", "我希望提前沟通吗？", "我需要一些时间",
])("does not turn an ungrounded or excluded turn into a card: %s", content => {
  expect(check(content)).toBeUndefined();
});
it.each([
  { summary: "我希望提前沟通因为伴侣有抑郁症" }, { title: "我怀孕了" }, { people: ["小雨"] },
  { timeline: [{ date: "2026-05-01", content: "我希望提前沟通并控制对方" }] },
  { timeline: [{ date: "2024-03-08", content: fact }] },
])("checks every field and the date: %j", changes => {
  expect(check(fact, changes)).toBeUndefined();
});
