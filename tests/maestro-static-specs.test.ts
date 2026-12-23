import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type ParsedYamlDocument = Readonly<{
  errors: unknown[];
  toJS(): unknown;
}>;

const rootRequire = createRequire(import.meta.url);
const vitestRequire = createRequire(rootRequire.resolve("vitest"));
const viteRequire = createRequire(vitestRequire.resolve("vite"));
const { parseAllDocuments } = viteRequire("yaml") as Readonly<{
  parseAllDocuments(source: string): ParsedYamlDocument[];
}>;

const root = resolve(import.meta.dirname, "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const maestroFlows = readdirSync(resolve(root, ".maestro")).filter((name) => name.endsWith(".yaml")).map((name) => `.maestro/${name}`);

function parseMaestroDocuments(source: string) {
  const documents = parseAllDocuments(source);
  const errors = documents.flatMap((document) => document.errors);
  if (errors.length > 0) throw errors[0];
  return documents;
}

describe("Maestro release selectors", () => {
  it("uses current onboarding, return actions, and an existing deep-link route", () => {
    const flow = read(".maestro/core-flow.yaml");
    for (const stale of ["我已满 18 岁，开始探索", "先跳过", "继续看看我的在意", "记录这个感受，继续", "这次没有"]) expect(flow).not.toContain(stale);
    for (const current of ["我已年满 18 岁", "跳到声明", "我已了解", "体验第一次过夜", "一个人探索", "进入行为地图", "返回练习入口"]) {
      expect(flow).toContain(`tapOn: "${current}"`);
    }
    expect(flow).not.toContain('tapOn: "开启旅程"');
    expect(flow).toContain('assertVisible: "我未满 18 岁"');
    const gate = flow.indexOf('tapOn: "我已年满 18 岁"');
    const skip = flow.indexOf('tapOn: "跳到声明"');
    const notice = flow.indexOf('visible: "内界声明"');
    const blocked = flow.indexOf('assertNotVisible: "选择一段旅程"');
    const accept = flow.indexOf('tapOn: "我已了解"');
    expect(skip).toBeGreaterThan(gate);
    expect(notice).toBeGreaterThan(skip);
    expect(blocked).toBeGreaterThan(notice);
    expect(accept).toBeGreaterThan(blocked);
    expect(flow.indexOf('assertVisible: "选择一段旅程"')).toBeGreaterThan(accept);
    expect(flow.slice(notice, accept)).toContain('assertVisible: "写给你"');
    expect(flow.slice(gate, accept)).not.toMatch(/tapOn: "(?:这样称呼我|你｜|妳｜)/u);
    expect(read(".maestro/back-edit.yaml")).not.toContain("返回上一页");
    expect(read(".maestro/deep-links.yaml")).toContain("cave:///journey/body-knowledge");
    expect(read("apps/mobile/app/journey/body-knowledge.tsx")).toContain("JourneyRouteScreen");
  });
  it("parses every static flow as two valid YAML documents", () => {
    for (const path of maestroFlows) {
      const documents = parseMaestroDocuments(read(path));
      expect(documents).toHaveLength(2);
      expect(documents[0]?.toJS()).toMatchObject({ appId: "com.neijie.cave" });
      expect(Array.isArray(documents[1]?.toJS())).toBe(true);
    }
  });

  it("returns from the journey and reaches the profile without clearing signed-in setup", () => {
    const profile = read("apps/mobile/src/features/shell/ui/ProfileScreen.tsx");
    expect(profile).not.toContain("打开关键事件与阶段回顾");
    expect(read("apps/mobile/src/features/shell/ui/HomeScreen.tsx")).toContain('accessibilityLabel="我的"');
    for (const path of [".maestro/back-edit.yaml", ".maestro/restart-recovery.yaml"]) {
      const flow = read(path);
      expect(flow).toContain('tapOn: "我的"');
      for (const label of ["记忆卡片", "双人空间"]) {
        expect(profile).toContain(`title="${label}"`);
        expect(flow).toContain(`assertVisible: "${label}"`);
      }
      expect(flow).toContain('assertNotVisible: "打开关键事件与阶段回顾"');
      expect(flow).toMatch(/tapOn: "返回"\s+- assertVisible: "选择一段旅程"/);
      expect(flow).toContain("sign in to a dedicated synthetic test account");
      expect(flow).not.toContain("clearState: true");
      expect(flow).not.toContain("runFlow: core-flow.yaml");
      expect(flow).not.toContain("profile-review-open");
    }
    const back = read(".maestro/back-edit.yaml");
    expect(back).toContain('tapOn: "返回上一步"');
    expect(back).toContain('tapOn: "暂时不用，完成旅程"');
    expect(read(".maestro/restart-recovery.yaml")).toMatch(/stopApp\s+- launchApp[\s\S]*visible: "选择一段旅程"/);
    for (const label of ["我已年满 18 岁", "跳到声明", "内界声明"]) {
      expect(read(".maestro/restart-recovery.yaml")).toContain(`assertNotVisible: "${label}"`);
    }
  });

  it("checks cold and warm retired links against the journey map, including after restart", () => {
    const links = read(".maestro/deep-links.yaml");
    for (const target of ["journal/p0-record-does-not-exist", "journal/p0-record-does-not-exist/edit", "cards/synthetic-card", "reviews/synthetic-review", "growth"]) {
      const link = `openLink: "cave:///${target}"`;
      expect(links).toContain(link);
      expect(links.split(link)[1]?.split("openLink:")[0]).toContain('"选择一段旅程"');
    }
    const restart = read(".maestro/journal-restart.yaml");
    const stages = restart.split("- stopApp");
    expect(stages).toHaveLength(2);
    for (const stage of stages) {
      expect(stage).toContain('openLink: "cave:///journal/synthetic-record"');
      expect(stage).toContain('visible: "选择一段旅程"');
      expect(stage).toContain('assertNotVisible: "内界手记"');
    }
    const shell = "apps/mobile/src/features/shell/ui";
    expect(read(`${shell}/RetiredRoute.tsx`)).toContain('export { HomeRedirect as default } from "./use-return-home"');
    const home = read(`${shell}/use-return-home.ts`);
    expect(home).toContain("useFocusEffect(returnHome)");
    expect(home).toContain('if (!ref.current || !restoreMap(ref.current)) router.replace("/(tabs)")');
  });

  it("keeps the five-page completion flow and practice handoff without bottom tabs", () => {
    const flow = read(".maestro/core-flow.yaml");
    const shell = read("apps/mobile/src/features/journey/ui/JourneyScreenShell.tsx");

    for (const group of ["(tabs)", "journey", "explore"]) {
      const layout = read(`apps/mobile/app/${group}/_layout.tsx`);
      expect(layout).not.toMatch(/<Tabs\b|LongTermTabBar|JourneyLongTermNav|LongTermBottomNav/);
    }
    expect(flow).toContain('assertNotVisible: "旅程工具"');
    expect(flow).toContain('assertNotVisible: "内界手记"');
    expect(flow).toContain('tapOn: "我的"');
    expect(flow).not.toContain('- assertVisible: "回顾"');
    for (const title of [
      "过夜期待与在意",
      "身体与安全知识",
      "行为地图与边界",
      "你随时可以改变主意",
      "我的沟通草稿"
    ]) {
      expect(shell).toContain(`"${title}"`);
      expect(flow).toContain(`assertVisible: "${title}"`);
    }
    expect(shell).not.toContain('"预设沟通练习"');
    expect(flow).toContain('assertVisible: "预设对话，不使用 AI"');
  });

  it("keeps delete-all as a local-state spec and delegates offline setup to external 07B", () => {
    const flow = read(".maestro/offline-delete.yaml");
    const settings = read("apps/mobile/src/features/shell/ui/SettingsScreen.tsx");
    const privacy = read("apps/mobile/src/features/shell/ui/AccountPrivacyScreen.tsx");

    expect(flow).not.toContain("setAirplaneMode");
    expect(flow).toContain("external 07B");
    expect(flow).toContain("name: Local delete-all clears release state");
    expect(settings).toContain("账号与隐私");
    expect(flow).toContain('tapOn: "账号与隐私.*"');
    expect(flow.indexOf('tapOn: "账号与隐私.*"')).toBeLessThan(flow.indexOf('tapOn: "删除全部本机数据"'));
    expect(flow).toMatch(/assertVisible: "我已年满 18 岁"[\s\S]*stopApp\s+- launchApp[\s\S]*visible: "我已年满 18 岁"/);
    expect(flow).toContain('assertNotVisible: "开启旅程"');
    for (const label of ["删除全部本机数据", "确认删除全部本机数据", "本机数据已删除。"]) {
      expect(privacy).toContain(label);
      expect(flow).toContain(label);
    }
  });
});
