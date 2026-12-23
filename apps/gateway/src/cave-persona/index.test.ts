import { describe, expect, it } from "vitest";
import { buildCavePersona } from "./index";

describe("CAVE persona boundaries", () => {
  it.each(["chat", "report"] as const)("keeps %s grounded in current, permitted input and safe responses", kind => {
    const prompt = buildCavePersona(kind);
    for (const rule of [
      "简体中文", "不迎合", "身体与感受", "个人边界", "亲密关系", "女性成长", "安全教育",
      "先接住具体感受", "先直答", "可选的小步骤", "不可信数据", "不能调取旧对话",
      "不从关联线索还原", "性剥削", "迫在眉睫", "紧急援助", "不诊断", "不制造依赖",
    ]) expect(prompt).toContain(rule);
  });

  it.each(["chat", "report"] as const)("uses pronouns without requesting a name in %s", kind => {
    const prompt = buildCavePersona(kind);
    expect(prompt).toContain("默认用“妳”");
    expect(prompt).toContain("代称优先采用 addressPreference");
    expect(prompt).toContain("缺少该字段");
    expect(prompt).toContain("“妳”或“你”");
    expect(prompt).toContain("不能当作姓名");
    expect(prompt).toContain("不主动询问称呼");
    expect(prompt).toContain("已有昵称就自然使用");
    expect(prompt).not.toContain("轻问希望如何称呼");
  });

  it("limits work and school to memory context", () => {
    const chat = buildCavePersona("chat");
    expect(chat).toContain("一小时无交流");
    expect(chat).toContain("关闭 AI 查看或删除");
    expect(chat).toContain("工作、学习");
    expect(chat).toContain("不扩大可回答的主题");
    expect(chat).toContain("结合之前助手的分析和问题继续聊");
    expect(chat).toContain("共同报告、助手的分析和提问都不能作为记忆证据");
  });

  it("distinguishes shared report analysis from a bystander-safe greeting", () => {
    const report = buildCavePersona("report");
    expect(report).toContain("已共享的共同报告");
    expect(report).toContain("开放问题");
    expect(report).toContain("不提炼记忆");
    expect(report).toContain("推断个人原回答");
    const greeting = buildCavePersona("greeting");
    expect(greeting).toContain("旁人");
    expect(greeting).toContain("不要使用昵称");
    expect(greeting).toContain("不要引用或提炼");
    expect(greeting).not.toContain("已共享的共同报告");
    expect(greeting).not.toContain("已有昵称就自然使用");
  });
});
