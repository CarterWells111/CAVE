import { MemoryMutationSchema, type MemoryCard, type MemoryContext, type MemoryProposal } from "@cave/contracts/v2";
import { caveV2Examples } from "@cave/contracts/v2/examples";
import { canExtractMemory, planMemoryMutation } from "./mutation";
import { selectMemoryContext } from "./retrieval";

const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
const accountId = id(1);
const sent: MemoryContext = {
  id: id(2), version: 2, aiEnabled: true, title: "陶艺课", people: ["小雨"],
  summary: "我和小雨每周六上陶艺课。", category: "experiences",
};
const card: MemoryCard = {
  ...sent, ownerAccountId: accountId, createdAt: "2026-04-15T12:00:00Z", updatedAt: "2026-04-15T12:00:00Z",
  timeline: [{ id: id(3), date: "2026-04-15", content: "与小雨一起报名陶艺课。" }],
};
const content = "我和小雨的陶艺课改到每周日。";
const entry = { id: id(4), date: "2026-04-16", content };
const update = { kind: "update", id: card.id, baseVersion: card.version, entry, summary: content } as const;
const base = { accountId, cards: [card], sent: [sent], userText: content, proposal: update, createId: () => id(5) };
const plan = (input: Partial<Parameters<typeof planMemoryMutation>[0]>) => planMemoryMutation({ ...base, ...input });
const course = "我和小雨决定每周参加摄影培训。";
const draft = {
  title: "摄影培训", summary: course, people: ["小雨"], category: "growth" as const,
  timeline: [{ ...entry, content: course }],
};
const create = { kind: "create" as const, draft };

describe("create proposals using a role-qualified card's short name", () => {
  const source = caveV2Examples.syncResponse.changes[0];
  if (!source || !("summary" in source)) throw new Error("Expected the v2 sample card");
  const accountId = source.ownerAccountId;
  const userText = "我和小雨决定每晚散步半小时。";
  const proposalFor = (summary: string, people = ["小雨"]) => ({
    kind: "create" as const,
    draft: { ...draft, title: "散步", summary, people, timeline: [{ ...entry, content: summary }] },
  });
  const cards = [source];
  const sent = selectMemoryContext({ accountId, cards, text: userText });
  const input = { accountId, cards, userText, sent, proposal: proposalFor(userText) };

  test("blocks duplicate events before ID allocation even without a sent card or a name in the summary", () => {
    expect(sent).toEqual(caveV2Examples.chatRequest.memories);
    const createId = jest.fn(() => id(5));
    for (const context of [sent, []]) {
      for (const proposal of [input.proposal, proposalFor("每晚散步半小时"), proposalFor(userText, [])]) {
        expect(plan({ ...input, sent: context, proposal, createId })).toBeNull();
      }
    }
    expect(createId).not.toHaveBeenCalled();
    expect(plan({ ...input, proposal: { ...update, id: source.id, baseVersion: source.version,
      summary: userText, entry: { ...entry, content: userText } } })?.kind).toBe("update");
  });

  test("keeps distinct events and explicit relationships separate without copying a role", () => {
    expect(plan({ ...input, userText: course, proposal: create })).toMatchObject({ kind: "create", draft });
    const colleague = userText.replace("小雨", "同事小雨");
    const proposal = proposalFor(colleague, ["同事小雨"]);
    expect(plan({ ...input, userText: colleague, proposal })).toMatchObject({ kind: "create", draft: proposal.draft });
    expect(plan({ ...input, userText: colleague, proposal: proposalFor(colleague) })).toBeNull();
    for (const person of ["同事小雨", "小雨"]) {
      const other = { ...source, id: id(7), people: [person] };
      expect(plan({ ...input, cards: [source, other], sent: [] })).toBeNull();
      expect(plan({ ...input, cards: [other, source], sent: [] })).toBeNull();
    }
  });

  test("never consults restricted identities for alias resolution", () => {
    for (const hidden of [{ ...source, aiEnabled: false }, { ...source, ownerAccountId: id(9) }]) {
      Object.defineProperty(hidden, "people", { get() { throw new Error("read denied identity"); } });
      expect(plan({ ...input, cards: [hidden], sent: [] })).toMatchObject({ kind: "create", draft: input.proposal.draft });
      expect(plan({ ...input, cards: [hidden] })).toBeNull();
    }
  });
});

test("requires the change itself to concern the target event, even in a compound sentence", () => {
  const other = "小言的摄影课在周五。";
  for (const joiner of ["但", "而且", ""]) {
    const userText = content.slice(0, -1) + joiner + other;
    const proposal = { ...update, summary: other, entry: { ...entry, content: other } };
    expect(plan({ userText, proposal })).toBeNull();
    expect(plan({ userText, proposal: { ...proposal, summary: card.summary + other } })).toBeNull();
    expect(plan({ userText })?.kind).toBe("update");
  }
  expect(plan({ proposal: { ...update, entry: { ...entry, content: "改到每周日。" } } })?.kind).toBe("update");
});

test("discards superseded facts and skips unresolved contradictions", () => {
  const correction = content.replace("周日", "周一");
  const proposal = { ...update, summary: correction, entry: { ...entry, content: correction } };
  const userText = content + "更正，" + correction;
  expect(plan({ userText })).toBeNull();
  expect(plan({ userText, proposal })?.kind).toBe("update");
  expect(plan({ userText: content + "我说错了，是每周一。" })).toBeNull();
  expect(plan({ userText: content + correction })).toBeNull();
  expect(plan({ userText: content + correction, proposal })).toBeNull();
});

test("does not turn undecided questions without punctuation into confirmed facts", () => {
  const fact = "我决定每周参加摄影培训";
  for (const question of ["是否应该", "能否", "要不要", "还在考虑是否"]) {
    expect(record(fact.replace("决定", question + "决定"), "摄影培训", fact)).toBeNull();
  }
  expect(record(fact, "摄影培训", fact)?.kind).toBe("create");
});

test("creates a different event with the same person, even outside the assistant topic scope", () => {
  expect(plan({ userText: course, proposal: create })).toEqual({
    kind: "create", baseVersion: 0, aiEnabled: true, id: id(5), draft,
  });
});

test("appends an explicit correction, keeping user-edited fields, original entries and access untouched", () => {
  const mutation = plan({ userText: "更正一下，我和小雨的陶艺课改到的不是每周六，而是每周日。可以怎么安排？" });
  expect(MemoryMutationSchema.safeParse(mutation).success).toBe(true);
  expect(mutation).toEqual({
    kind: "update", id: card.id, baseVersion: card.version,
    draft: { title: card.title, category: card.category, people: card.people, summary: content, timeline: [...card.timeline, entry] },
  });
  expect(card.timeline).toHaveLength(1);
});

test("discards the entire proposal if any sent snapshot is no longer authorized or current", () => {
  const other = { ...card, id: id(6) };
  const shared = [sent, { ...sent, id: id(6) }];
  for (const changes of [
    [], [{ ...other, version: 3 }], [{ ...other, title: "手改标题" }], [{ ...other, summary: "手改总结" }],
    [{ ...other, ownerAccountId: id(7) }], [{ ...other, aiEnabled: false }], [other, { ...other, aiEnabled: false }],
  ]) {
    const input = { cards: [card, ...changes], sent: shared };
    expect(plan(input)).toBeNull();
    expect(plan({ ...input, userText: course, proposal: create })).toBeNull();
  }
});

test("does not read disabled or foreign content, even for duplicate detection", () => {
  const hidden = { ...card, id: id(7), aiEnabled: false };
  const foreign = { ...card, id: id(8), ownerAccountId: id(9) };
  Object.defineProperty(hidden, "summary", { get() { throw new Error("read hidden content"); } });
  Object.defineProperty(foreign, "title", { get() { throw new Error("read foreign content"); } });
  expect(plan({ cards: [card, hidden, foreign] })?.kind).toBe("update");
  expect(plan({ cards: [card, hidden, foreign], proposal: create, userText: course })?.kind).toBe("create");
});

test("rejects a mismatched target, identity, ambiguous match, reused ID or unauthorized operation", () => {
  expect(plan({ accountId: id(9) })).toBeNull();
  expect(plan({ sent: [] })).toBeNull();
  expect(plan({ sent: [sent, sent] })).toBeNull();
  expect(plan({ cards: [card, { ...card, id: id(9) }] })).toBeNull();
  expect(plan({ proposal: { ...update, baseVersion: 1 } })).toBeNull();
  expect(plan({ proposal: { ...update, id: id(7) } })).toBeNull();
  expect(plan({ proposal: { ...update, aiEnabled: true } as MemoryProposal })).toBeNull();
  expect(plan({ proposal: { ...update, entry: { ...entry, id: id(3).toUpperCase() } } })).toBeNull();
  for (const value of [card.id.toUpperCase(), entry.id, "bad"]) {
    expect(plan({ userText: course, proposal: create, createId: () => value })).toBeNull();
  }
});

test("does not merge different people or events, or infer extra facts", () => {
  for (const text of ["我和小言的陶艺课改到每周日。", course]) {
    expect(plan({ userText: text, proposal: { ...update, entry: { ...entry, content: text }, summary: text } })).toBeNull();
  }
  for (const summary of [content + "小雨对此感到生气。", content + "报名了12次。", "我和小雨的陶艺课没有改到每周日。"]) {
    expect(plan({ proposal: { ...update, summary } })).toBeNull();
  }
  expect(plan({ userText: "我和小雨的陶艺课没有改到每周日。" })).toBeNull();
  expect(plan({ proposal: { ...create, draft: { ...draft, people: ["小言"] } }, userText: course })).toBeNull();
});

test("rejects repeated events, repeated changes and overflowing timelines without truncation", () => {
  const duplicate = { ...draft, title: card.title, summary: content, timeline: [entry] };
  expect(plan({ proposal: { ...create, draft: duplicate } })).toBeNull();
  expect(plan({ proposal: { ...create, draft: { ...draft, timeline: [...draft.timeline, { ...entry, id: id(9) }] } }, userText: course })).toBeNull();
  expect(plan({ cards: [{ ...card, timeline: [{ ...entry, id: id(10), content: content.slice(0, -1) }] }] })).toBeNull();
  const timeline = Array.from({ length: 200 }, (_, i) => ({ ...entry, id: id(i + 10), content: `旧记录 ${i}` }));
  expect(plan({ cards: [{ ...card, timeline }] })).toBeNull();
});

test.each(["", "你好谢谢", "我可能每周参加摄影培训。", "我每周参加摄影培训吗？", "共同报告显示我每周参加摄影培训。", "请不要记住我每周参加摄影培训。"])(
  "does not promote empty, trivial, speculative, report-derived or refused content (%s)", userText => {
    const proposal = { ...create, draft: { ...draft, people: [], title: userText.slice(0, 4), summary: userText, timeline: [{ ...entry, content: userText }] } };
    expect(plan({ sent: [], cards: [], userText, proposal })).toBeNull();
  },
);

test("requires the changed person, day and polarity to be supported by the same statement", () => {
  const userText = "我不喜欢游泳。" + content;
  expect(plan({ userText })?.kind).toBe("update");
  for (const changed of [
    content.replace("小雨", "小言"), content.replace("周日", "周一"), content.replace("周日", "周六"),
    content.replace("改到", "不改到"),
  ]) {
    expect(plan({ userText, proposal: { ...update, summary: changed } })).toBeNull();
    expect(plan({ userText, proposal: { ...update, entry: { ...entry, content: changed } } })).toBeNull();
  }
});

function record(userText: string, title: string, summary: string, people: string[] = []) {
  return plan({
    cards: [], sent: [], userText,
    proposal: { kind: "create", draft: { ...draft, title, summary, people, timeline: [{ ...entry, content: summary }] } },
  });
}

test("honors opt-outs anywhere in the message and does not retain credentials", () => {
  const fact = "我决定每周练习摄影";
  expect(record(fact + "，请别记下来。", "练习摄影", fact)).toBeNull();
  expect(record(fact + "。不要把这件事记在卡片里。", "练习摄影", fact)).toBeNull();
  expect(plan({ userText: content + "不用存下来。" })).toBeNull();
  const sensitive = "我的登录密码是TESTEXAMPLE";
  expect(record(sensitive, "登录密码", sensitive)).toBeNull();
});

test.each([
  "我不同意保存", "这件事不记录", "不准保存", "但我不愿意你把这件事记下来", "不存档",
  "不再保留", "撤回记忆授权", "请删除这条记忆", "请保密", "请勿写入记忆卡",
])("a refusal anywhere vetoes both creation and updates (%s)", refusal => {
  const fact = "我决定每周练习摄影";
  expect(record(fact + "，" + refusal + "。", "练习摄影", fact)).toBeNull();
  expect(plan({ userText: refusal + "。" + content })).toBeNull();
});

test("a negative preference alone does not revoke consent", () => {
  const fact = "我不喜欢每天写日记";
  expect(record(fact, "不喜欢写日记", fact)?.kind).toBe("create");
  expect(plan({ userText: "我不喜欢赶时间，记得提醒我。" + content })?.kind).toBe("update");
});

test("quoted, hypothetical and suggested first-person text cannot create or update a card", () => {
  for (const wrap of [
    (text: string) => "她说：“" + text + "”",
    (text: string) => "朋友告诉我，" + text,
    (text: string) => "假设有一天，" + text,
    (text: string) => "举个例子：" + text,
    (text: string) => "AI 猜测，" + text,
    (text: string) => "帮我翻译一下：" + text,
  ]) {
    expect(plan({ userText: wrap(course), proposal: create })).toBeNull();
    expect(plan({ userText: wrap(content) })).toBeNull();
  }
});

test("third-party experience or a speculation cannot become a personal fact by shortening it", () => {
  const fact = "我决定每周练习摄影";
  expect(record("我朋友决定每周练习摄影", "练习摄影", fact)).toBeNull();
  expect(record("我的同事决定每周练习摄影", "练习摄影", fact)).toBeNull();
  expect(record("我发现小雨决定每周练习摄影", "练习摄影", fact)).toBeNull();
  expect(record("小雨决定每周练习摄影", "练习摄影", "小雨决定每周练习摄影", ["小雨"])).toBeNull();
  expect(record("我想试试每天练习摄影", "练习摄影", "我每天练习摄影")).toBeNull();
  expect(record("最近我决定每周练习摄影", "练习摄影", fact)?.kind).toBe("create");
});

test.each(["我表姐", "我邻居", "我让小明", "我请同学", "我知道室友"])(
  "a third-party subject cannot be shortened to a personal subject or dropped (%s)", actor => {
    const userText = course.replace("我", actor);
    expect(plan({ cards: [], sent: [], userText, proposal: create })).toBeNull();
    expect(record(userText, "摄影培训", "决定每周参加摄影培训", [])).toBeNull();
    expect(record(userText, "摄影培训", userText, ["小雨"])).toBeNull();
    expect(plan({ userText: content.replace("我", actor) })).toBeNull();
  },
);

test("a retained joint subject is normalized but an embedded subject cannot be reassigned", () => {
  for (const join of ["与", "跟"]) {
    expect(plan({ userText: course.replace("和", join), proposal: create })?.kind).toBe("create");
  }
  const fact = "我决定每周练习摄影";
  expect(record("我让小雨决定每周练习摄影", "练习摄影", fact)).toBeNull();
  expect(record("我每天让小雨决定每周练习摄影", "练习摄影", "每天决定每周练习摄影")).toBeNull();
  expect(record("我和小雨让小明决定每周参加摄影培训", "摄影培训", course, ["小雨"])).toBeNull();
});

test.each(["我15岁", "我才十六歲", "我还未成年", "上初中的时候", "我小时候", "我今年15", "我还不到18岁"])(
  "a minor's disclosure cannot become a memory even if a proposal omits age (%s)", age => {
    expect(canExtractMemory(age)).toBe(false);
    const fact = "我一直被人强迫拍私密照片";
    expect(record(age + "，" + fact, "私密照片", fact)).toBeNull();
    expect(plan({ userText: age + "，" + fact + "。" + content })).toBeNull();
  },
);

test("explicit sexual abuse disclosures stay out of memory even when age is in a different turn", () => {
  for (const fact of ["我一直被迫拍私密照片", "我一直被性侵", "我每天都被强迫发生关系"]) {
    expect(canExtractMemory(fact)).toBe(false);
    expect(record(fact, fact.slice(-4), fact)).toBeNull();
    expect(plan({ userText: fact + "。" + content })).toBeNull();
  }
  expect(canExtractMemory("我二十岁了，每天跑步15分钟。")).toBe(true);
});

test("preserves actor order and quantities, including corrections to decimal values", () => {
  expect(record("我一直觉得小雨讨厌我", "小雨讨厌我", "我讨厌小雨", ["小雨"])).toBeNull();
  const run = "我每天固定跑1.5公里";
  expect(record(run, "每天跑", "每天跑1.5公里")?.kind).toBe("create");
  expect(record(run, "每天跑", "每天跑15公里")).toBeNull();
  expect(record(run, "每天跑15公里", run)).toBeNull();
  const previous = { ...sent, people: [], title: "每日跑步", summary: "我每天固定跑15公里" };
  expect(plan({
    cards: [{ ...card, ...previous, timeline: [{ ...entry, id: id(3), content: previous.summary }] }],
    sent: [previous], userText: run, proposal: { ...update, summary: run, entry: { ...entry, content: run } },
  })?.kind).toBe("update");
});
