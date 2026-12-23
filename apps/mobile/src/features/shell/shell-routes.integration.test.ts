declare const __dirname: string;

const { readFileSync } = jest.requireActual<typeof import("node:fs")>("node:fs");
const { resolve } = jest.requireActual<typeof import("node:path")>("node:path");

function source(path: string) {
  return readFileSync(resolve(__dirname, "../../../app", path), "utf8");
}

test("journey and profile use stack navigation without exposing a bottom bar or old tools", () => {
  expect(source("(tabs)/_layout.tsx")).toContain("<Stack");
  for (const layout of ["(tabs)", "journey", "explore"]) {
    expect(source(layout + "/_layout.tsx")).not.toMatch(/<Tabs|LongTermTabBar|JourneyLongTermNav/u);
  }
  expect(source("(tabs)/index.tsx")).toContain('from "./journey"');
  const home = source("(tabs)/journey.tsx");
  expect(home).toContain('router.push("/(tabs)/profile")');
  expect(home).toContain('pathname: "/explore/[journeyId]"');
  expect(home).toContain('scenario: "first-overnight"');
  expect(home).not.toMatch(/旅程工具|\/practice|\/reviews|replaceActiveReview/u);
  const profile = source("(tabs)/profile.tsx");
  expect(profile).toContain("openMemory()");
  expect(profile).toContain("openRooms()");
  expect(home + profile).not.toMatch(/cards\.list|useGrowthRecords|reviewHistory|\/growth|\/journal/u);
});

test.each([
  "(tabs)/journal", "(tabs)/reviews", "journal/_layout", "journal/[id]",
  "journal/[id]/edit", "journal/[id]/add", "journal/[id]/entry/[entryId]",
  "journal/new", "journal/review", "cards/_layout", "cards/[id]",
  "reviews/_layout", "reviews/[id]", "reviews/topic/[id]",
  "growth", "assistant", "assistant-history",
])("retired route %s has no side effects, data reads, or old screens", (route) => {
  expect(source(route + ".tsx").trim()).toMatch(/^export \{ default \} from "(?:\.\.\/)+src\/features\/shell\/ui\/RetiredRoute";$/u);
});

test("keeps account and privacy controls outside journey completion without legacy notices", () => {
  expect(source("(tabs)/profile.tsx")).toContain('router.push("/settings")');
  expect(source("settings/_layout.tsx")).not.toContain("ShellRouteGate");
  const settings = source("settings/index.tsx");
  expect(settings).toContain('router.push("/settings/account-privacy")');
  expect(settings).toContain("logout: auth.logout");
  expect(settings).not.toContain("runtime.deleteAllData()");
  expect(settings).not.toContain("/auth/delete-account");
  const privacy = source("settings/account-privacy.tsx");
  expect(privacy).toContain("runtime.deleteAllData()");
  expect(privacy).not.toContain("auth.logout");
  expect(privacy).toContain('router.push("/auth/delete-account")');
  expect(privacy).not.toContain("privacySettings");
  expect(source("auth/email.tsx")).not.toMatch(/auth\.logout|\/auth\/delete-account/u);
});

test("completing a journey keeps its draft and rehearsal without opening the old card manager", () => {
  const finish = source("journey/final-preparation.tsx");
  expect(finish).toContain("controller.saveCommunicationCard()");
  expect(finish).toContain("controller.completeInitialJourney()");
  expect(finish).toContain('router.replace("/(tabs)")');
  expect(finish).toContain('pathname: "/practice"');
  expect(finish).not.toContain("/cards/");
  for (const route of ["(tabs)/practice.tsx", "practice/session.tsx"]) {
    expect(source(route)).toContain('adult.status !== "authorized"');
  }
});
