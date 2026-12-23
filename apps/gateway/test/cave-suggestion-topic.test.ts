import { expect, it } from "vitest";
import { needsSafetySuggestions, sharedSuggestionTopic } from "../src/services/cave-suggestion-topic";

it("recognizes related ideas without treating question words as a topic", () => {
  expect(sharedSuggestionTopic("我总是失眠", "睡前有哪些习惯可以调整？")).toBe(true);
  expect(sharedSuggestionTopic("怎样改善睡眠？", "怎样表达边界？")).toBe(false);
  const stage = "明天要上台发言，紧张得睡不着";
  for (const line of ["我怎么在台上自然地开口？", "能示范一句平静的开场白吗？", "如果我讲到一半卡住，怎么办？"]) {
    expect(sharedSuggestionTopic(stage, line)).toBe(true);
  }
  const hurt = "如果他一听到独处就很受伤，我怎么接着说？";
  for (const line of ["如果他担心被冷落，能示范一句温和的回应吗？", "如果他情绪激动，我该怎么稳住自己？"]) {
    expect(sharedSuggestionTopic(hurt, line)).toBe(true);
  }
});

it("distinguishes educational questions from disclosures of danger", () => {
  expect(needsSafetySuggestions("怎样判断是否越界？", "威胁是危险信号。")).toBe(false);
  expect(needsSafetySuggestions("有人正在威胁我，怎样判断是否越界？")).toBe(true);
  expect(needsSafetySuggestions("我担心是强迫症。")).toBe(false);
  expect(sharedSuggestionTopic("男朋友和女朋友", "友情")).toBe(false);
});
