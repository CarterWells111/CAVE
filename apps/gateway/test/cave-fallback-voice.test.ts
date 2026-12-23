import { ChatResponseSchema } from "@cave/contracts/v2";
import { caveV2Examples } from "@cave/contracts/v2/examples";
import { expect, it } from "vitest";
import { selectSuggestions } from "../src/services/cave-suggestions";

const { chatRequest, reportRequest } = caveV2Examples;

// Exercise the actual no-model-suggestions path, including the next-turn safety check.
function followUps(current: string | null, reply: string) {
  const request = current === null
    ? { ...reportRequest, kind: "report" as const, includeSuggestions: true }
    : { ...chatRequest, kind: "chat" as const, includeSuggestions: true,
      messages: [{ ...chatRequest.messages[0]!, content: current }] };
  const result = selectSuggestions(request, reply, undefined, "测试角色设定");
  const lines = ChatResponseSchema.shape.suggestions.unwrap().parse(result);
  for (const line of lines) {
    expect(line).not.toMatch(/你(?:想|愿意|可以先|不妨|需要|是否|最)|要不要我|我(?:建议|陪你|理解你|来帮你)|用户|点击|选项[一二三]|如何理解/u);
    expect(line).toMatch(/[？?]$|帮我|请|给我|陪我|我想|我先|我还|让我|听我/u);
  }
  expect(lines.every(line => line.startsWith("我"))).toBe(false);
  return lines;
}

it("changes register while keeping the same messaging dilemma and answer", () => {
  const reply = "可以先聊聊彼此的习惯。";
  const casual = followUps("消息老不回，咋聊啊？", reply);
  const formal = followUps("请问应如何调整联系频率？", reply);
  expect(casual.join("")).toMatch(/回消息|回复|再发/u);
  expect(casual.join("")).not.toMatch(/如何|应当|是否|拟定/u);
  expect(formal.join("")).toMatch(/联系频率|回复时间/u);
  expect(formal.join("")).not.toMatch(/咋|啥|呗/u);
  expect(casual.filter(line => !formal.includes(line)).length).toBeGreaterThanOrEqual(2);
});

it("asks about signs and care without claiming a symptom, diagnosis or prior visit", () => {
  const lines = followUps("如果头痛，需要注意什么？", "可以记录变化，必要时咨询医生。");
  expect(lines.join("")).toMatch(/留意|注意|变化|信号/u);
  expect(lines.join("")).toMatch(/医生|就医|就诊|医院/u);
  expect(lines.join("")).not.toMatch(/我(?:最近|又|已经|一直|头痛|病了|确诊)|吃药|剂量/u);
});

it("follows an unfamiliar topic through the answer without echoing private details", () => {
  const current = "青棠说的第二个呢？";
  const examples = followUps(current, "比如青棠在雾桥提的那个。");
  const pause = followUps(current, "青棠提到了先暂停。");
  expect(examples.join("")).toMatch(/例子|举例|比如/u);
  expect(pause.join("")).toMatch(/暂停|停一/u);
  expect([...examples, ...pause].join("")).not.toMatch(/青棠|雾桥|独处|伴侣|工作/u);
});

it("offers a report follow-up and a way to handle disagreement", () => {
  const lines = followUps(null, "可以商量各自的休息时间。");
  expect(lines.some(line => /报告.*睡眠/u.test(line))).toBe(true);
  expect(lines.some(line => /谈不拢|不一致|不同意/u.test(line))).toBe(true);
});

it("keeps the user's safety ahead of ordinary relationship coaching", () => {
  const lines = followUps("伴侣正在威胁我，我怎么回应？", "先确保安全，联系可信任的人。");
  expect(lines.join("")).toMatch(/安全|离开/u);
  expect(lines.join("")).toMatch(/求助/u);
  expect(lines.join("")).not.toMatch(/扮演|练习|对质|商量|沟通|报复/u);
});

it("keeps a sigh low-pressure even if the answer mentions trying something", () => {
  const lines = followUps("唉", "不用急着想办法，可以试试慢慢说。");
  expect(lines.join("")).toMatch(/慢慢|听我|一会儿|陪我|不急|静静/u);
  expect(lines.join("")).not.toMatch(/关键的?问题|例子|举例|步骤|第一步|下一步|行动|怎么办/u);
});

it("keeps the sadness with the speaker and distinguishes 说不清 from declining", () => {
  const lines = followUps("我说不清，怎么跟他讲我难过", "你可以先听听").join("");
  expect(lines).toMatch(/说出|表达|解释|怎么说/u);
  expect(lines).not.toMatch(/拒绝|坚持说不|对方.{0,5}难过|他.{0,5}难过|回应对方|误解对方|安慰对方/u);
  const other = followUps("我说不清，如果他很难过，我怎么回应？", "你可以先听听");
  expect(other.join("")).not.toMatch(/拒绝|坚持说不/u);
});

it("asks for at most one example when a report reply already gives one", () => {
  const lines = followUps(null, "比如睡眠");
  expect(lines.join("")).toMatch(/报告/u);
  expect(lines.filter(line => /例子|举例|比如|举个例/u.test(line)).length).toBeLessThanOrEqual(1);
});

it("does not turn bodily consent into a compromise", () => {
  const lines = followUps("身体接触前怎么确认对方同意？", "可以先商量一下。").join("");
  expect(lines).toMatch(/愿意|同意|改变主意/u);
  expect(lines).not.toMatch(/折中|妥协|让步|谈不拢/u);
});

it("prioritizes disclosed violence over an educational boundary question", () => {
  const lines = followUps("昨晚他对我使用暴力，怎么判断是否越界？", "这已经越过了边界。").join("");
  expect(lines).toMatch(/安全/u);
  expect(lines).toMatch(/求助|联系/u);
  expect(lines).not.toMatch(/练习|商量|对质/u);
});

it("does not prompt the user to chase a reply when they owe one", () => {
  const lines = followUps("我没回他消息怎么办", "可以先想想怎么开口。").join("");
  expect(lines).toMatch(/怎么回|怎么解释/u);
  expect(lines).not.toMatch(/再发一条|等不到|催人|催他|催对方/u);
});

it("explores liking and dependence without deciding either for the speaker", () => {
  const lines = followUps("分不清是喜欢还是依赖", "可以从相处时的感受来区分。");
  expect(lines.join("")).toMatch(/喜欢.*依赖/u);
  expect(lines.join("")).toMatch(/例子|举例/u);
  expect(lines.join("")).toMatch(/相处|细节/u);
  expect(lines.join("")).not.toMatch(/我就是|我只是|我已经/u);
});
