declare const __dirname: string;

const { readFileSync, readdirSync } = jest.requireActual<typeof import("node:fs")>("node:fs");
const { resolve } = jest.requireActual<{
  resolve(...paths: string[]): string;
}>("node:path");

test("journey routes stay thin and contain no storage, network, model or SQL imports", () => {
  const routeDirectory = resolve(__dirname, "../../../../app/journey");
  const sources = readdirSync(routeDirectory)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => readFileSync(resolve(routeDirectory, name), "utf8"))
    .join("\n");

  const forbidden = [
    "core/storage",
    "core/network",
    ["Gateway", "Client"].join(""),
    ["Model", "Provider"].join(""),
    "SELECT\\s",
    "INSERT\\s",
    ["fe", "tch\\("].join("")
  ];
  expect(sources).not.toMatch(new RegExp(forbidden.join("|"), "u"));
});

test("the root entry opens the public tabs without reading persisted shell state", () => {
  const indexSource = readFileSync(
    resolve(__dirname, "../../../../app/index.tsx"),
    "utf8"
  );

  expect(indexSource).toContain("useEffect(returnHome, [returnHome])");
  expect(indexSource).not.toContain("shellState.load()");
  expect(indexSource).not.toContain("resolveShellLaunchPath");
  expect(indexSource).not.toContain("<HealthScreen");
  expect(indexSource).not.toContain("<Redirect");
});

test("exactly five canonical content routes compose their matching page components", () => {
  const routeDirectory = resolve(__dirname, "../../../../app/journey");
  const expected = {
    "body-knowledge": "BodyKnowledgePage",
    overnight: "OvernightPage",
    "behavior-map": "BehaviorMapPage",
    reflection: "ConsentReminderPage",
    "final-preparation": "FinalPreparationPage"
  };
  expect(Object.keys(expected)).toHaveLength(5);
  for (const [route, component] of Object.entries(expected)) {
    expect(readFileSync(resolve(routeDirectory, `${route}.tsx`), "utf8")).toContain(`<${component}`);
  }
});

test("the Expo Router app directory contains no test or spec modules", () => {
  const appDirectory = resolve(__dirname, "../../../../app");
  const testModules = readdirSync(appDirectory, { recursive: true })
    .map((name) => name.toString())
    .filter((name) => /(?:^|[\\/]).+\.(?:test|spec)\.[jt]sx?$/u.test(name));

  expect(testModules).toEqual([]);
});

test("legacy aliases and the removed journey practice route redirect safely", () => {
  const routeDirectory = resolve(__dirname, "../../../../app/journey");
  const aliases = {
    "behavior-attitudes": "/journey/behavior-map",
    checklist: "/journey/final-preparation",
    "communication-card": "/journey/final-preparation",
    "preset-practice": "/practice",
  };

  expect(Object.keys(aliases)).toHaveLength(4);
  for (const [route, destination] of Object.entries(aliases)) {
    const source = readFileSync(resolve(routeDirectory, `${route}.tsx`), "utf8");
    expect(source).toContain("<Redirect");
    expect(source).toContain(`href="${destination}"`);
    expect(source).not.toContain("<JourneyRouteScreen");
  }
});

test("the production route inventory contains five content routes and four compatibility aliases", () => {
  const routeDirectory = resolve(__dirname, "../../../../app/journey");
  const auxiliaryModules = ["_layout.tsx", "welcome.tsx", "preface.tsx", "adult-gate.tsx"];
  const productionRoutes = readdirSync(routeDirectory)
    .filter((name) => name.endsWith(".tsx"))
    .filter((name) => !auxiliaryModules.includes(name))
    .sort();

  expect(productionRoutes).toEqual([
    "behavior-attitudes.tsx",
    "behavior-map.tsx",
    "body-knowledge.tsx",
    "checklist.tsx",
    "communication-card.tsx",
    "final-preparation.tsx",
    "overnight.tsx",
    "preset-practice.tsx",
    "reflection.tsx",
  ]);
});
