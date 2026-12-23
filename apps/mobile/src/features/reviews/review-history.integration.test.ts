declare const __dirname: string;

const { readFileSync } = jest.requireActual<typeof import("node:fs")>("node:fs");
const { resolve } = jest.requireActual<typeof import("node:path")>("node:path");

const source = (path: string) => readFileSync(resolve(__dirname, path), "utf8");

test("keeps review payloads out of list queries and raw SQL out of routes", () => {
  const repository = source("infrastructure/sql-review-history-repository.ts");
  const listQuery = "SELECT id, root_id, parent_version_id, title, review_date, status, created_at FROM journey_review_versions ORDER BY review_date DESC, created_at DESC";
  expect(repository).toContain(listQuery);
  expect(listQuery).not.toContain("payload");

  const routes = ["../../../app/(tabs)/profile.tsx", "../../../app/(tabs)/reviews.tsx", "../../../app/reviews/[id].tsx"]
    .map(source).join("\n");
  expect(routes).not.toMatch(/SELECT\s|INSERT\s|UPDATE\s|DELETE\s+FROM|fetch\(|axios|openai|anthropic/iu);
});

test("keeps review history and branching out of public navigation", () => {
  const profile = source("../../../app/(tabs)/profile.tsx");
  const hub = source("../../../app/(tabs)/reviews.tsx");
  const detail = source("../../../app/reviews/[id].tsx");
  expect(profile).not.toMatch(/useGrowthRecords|reviewHistory|\/growth/u);
  for (const route of [hub, detail]) {
    expect(route).toContain("RetiredRoute");
    expect(route).not.toMatch(/reviewHistory|replaceActiveReview|branchFromReview/u);
  }
});
