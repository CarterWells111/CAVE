import { caveV2Examples } from "@cave/contracts/v2/examples";
import { expect, it } from "vitest";
import { selectSuggestions } from "../src/services/cave-suggestions";

const { chatRequest, reportRequest } = caveV2Examples;

// Former template triggers must stay empty without model candidates.
it.each([
  ["消息老不回，咋聊啊？", "可以先聊聊彼此的习惯。"],
  ["请问应如何调整联系频率？", "可以先聊聊彼此的习惯。"],
  ["青棠说的第二个呢？", "比如青棠在雾桥提的那个。"],
  ["青棠说的第二个呢？", "青棠提到了先暂停。"],
  ["如果头痛，需要注意什么？", "可以记录变化，必要时咨询医生。"],
  [null, "可以商量各自的休息时间。"],
  ["伴侣正在威胁我，我怎么回应？", "先确保安全，联系可信任的人。"],
  ["唉", "不用急着想办法，可以试试慢慢说。"],
  ["我说不清，怎么跟他讲我难过", "你可以先听听"],
  ["我说不清，如果他很难过，我怎么回应？", "你可以先听听"],
  [null, "比如睡眠"],
  ["身体接触前怎么确认对方同意？", "可以先商量一下。"],
  ["昨晚他对我使用暴力，怎么判断是否越界？", "这已经越过了边界。"],
  ["我没回他消息怎么办", "可以先想想怎么开口。"],
  ["分不清是喜欢还是依赖", "可以从相处时的感受来区分。"],
  ["你可以做什么", "我可以陪你聊聊身体不舒服、边界和心情。"],
  ["今天感觉心情有点低落", "我在，可以慢慢说。"],
] as const)("never invents a follow-up for %s / %s", (current, reply) => {
  const request = current === null
    ? { ...reportRequest, kind: "report" as const, includeSuggestions: true }
    : { ...chatRequest, kind: "chat" as const, includeSuggestions: true,
      messages: [{ ...chatRequest.messages[0]!, content: current }] };
  expect(selectSuggestions(request, reply, undefined, "测试角色设定")).toBeUndefined();
});
