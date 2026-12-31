import { FIRST_OVERNIGHT, getSampleJourney, SAMPLE_JOURNEYS } from "./catalog";

describe("explore catalog", () => {
  it("keeps the original routes when inserting desire as the second journey", () => {
    expect(SAMPLE_JOURNEYS.map(({ id, title }) => ({ id, title }))).toEqual(
      ["journey-01", "desire", "journey-02", "journey-03", "journey-04", "journey-05", "journey-06"].map((id, index) => ({
        id,
        title: `旅程 0${index + 1}`,
      })),
    );
    expect(new Set(SAMPLE_JOURNEYS.map(({ id }) => id)).size).toBe(7);
  });

  it("preserves the body and pleasure readings and the shared preference card", () => {
    const body = SAMPLE_JOURNEYS[0]!;
    expect(body.preview).toBe(false);
    expect(body.pages.map(({ kind }) => kind)).toEqual(["introduction", "content", "end"]);
    expect(body.pages.map(({ title }) => title)).toEqual([
      "认识我的身体",
      "洗澡时，怎么清洗外阴？",
      "和图里长得不一样，要紧吗？",
    ]);
    expect(body.pages[0].showVulvaDiagram).toBe(true);
    expect(body.pages.map(page => page.sources?.length)).toEqual([3, 1, 2]);
    expect(body.pages[2].careNote?.body).toContain("妇科或皮肤科");

    const pleasure = getSampleJourney("journey-02")!;
    expect(pleasure.preview).toBe(false);
    expect(pleasure.subtitle).toBe("认识愉悦的方式");
    expect(pleasure.pages.map(({ title }) => title)).toEqual([
      "亲密没有固定顺序", "认识不同的亲密方式", "选择可以留给自己",
    ]);
    expect(pleasure.pages[1].cards?.map(({ title }) => title)).toEqual([
      "亲吻与身体触碰", "乳房刺激", "手指触碰外阴", "口交", "阴道纳入", "独自探索", "肛门纳入",
    ]);
    expect(pleasure.pages[1].cards?.[5]?.tag).toBe("可选");
    expect(pleasure.pages[1].cards?.[6]?.tag).toBe("展开补充");
    expect(pleasure.pages[1].footer).toContain("任何时候、出于任何原因");
    for (const journey of SAMPLE_JOURNEYS) {
      expect(journey.preview).toBe(false);
      expect(journey.icon).toEqual(expect.any(String));
      expect(journey.pages.map(({ kind }) => kind)).toEqual(["introduction", "content", "end"]);
      expect(journey.pages.every(({ body }) => body.length > 0)).toBe(true);
    }
    expect(getSampleJourney("journey-04")!.pages[2].preferenceCard).toBe(true);
    expect(getSampleJourney("journey-05")!.pages[1].cards?.map(({ title }) => title)).toEqual(["舒适与清洁", "保护出现意外", "检测与求助"]);
    expect(getSampleJourney("journey-06")!.pages[2].preferenceCard).toBe(true);
    expect(new Set(SAMPLE_JOURNEYS.map(({ icon }) => icon)).size).toBe(7);
  });

  it("keeps the three-page desire reading and four optional questions in 02", () => {
    const desire = getSampleJourney("desire")!;
    expect(desire.compactReading).toBe(true);
    expect(desire.subtitle).toBe("理解我的性欲");
    expect(desire.pages.map(page => page.title)).toEqual([
      "你会有「想要」的时候吗？", "我只是在看科普，怎么下面就湿了？", "性欲也可以只是一点期待",
    ]);
    expect(desire.pages.map(page => page.cards?.length)).toEqual([1, 1, 2]);
    expect(desire.pages.map(page => page.sources?.length)).toEqual([2, 2, 1]);
    for (const page of desire.pages) {
      for (const source of page.sources!) {
        expect(source.label).toContain("英文原文");
        expect(source.url).toMatch(/^https:\/\/www\.(betterhealth\.vic\.gov\.au|nhs\.uk|sexualhealthoxfordshire\.nhs\.uk)\//u);
      }
    }
    expect(desire.pages[0].cards![0]!.body).toContain("最近特别累、压力大的时候，可能就少了些兴致");
    expect(desire.pages[1].body).toContain("单凭湿不湿，还说不准自己心里想不想");
    expect(desire.pages[2].body).toContain("这份对性愉悦的期待也可以是性欲");
    expect(desire.pages[2].footer).toContain("如果一直没有这样的感觉，也没关系。");
  });

  it("looks up each known sample without conflating it with the optional scenario", () => {
    for (const journey of SAMPLE_JOURNEYS) expect(getSampleJourney(journey.id)).toBe(journey);
    expect(FIRST_OVERNIGHT).toEqual({ id: "first-overnight", title: "第一次过夜" });
    expect(getSampleJourney(FIRST_OVERNIGHT.id)).toBeUndefined();
  });

  it.each([undefined, null, 1, {}, [], ["journey-01"], "", "journey-00", "journey-07", "JOURNEY-01", " journey-01", "toString", "__proto__"])(
    "rejects an unknown or malformed identifier (%j)", (id) => {
      expect(getSampleJourney(id)).toBeUndefined();
    },
  );
});
