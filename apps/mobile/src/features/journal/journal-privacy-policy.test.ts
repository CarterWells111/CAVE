import { readFileSync } from "node:fs";
import { join } from "node:path";

test("journal production modules contain no network, analytics or console calls", () => {
  const root = join(__dirname);
  const files = [
    "application/journal-service.ts", "infrastructure/in-memory-journal-repository.ts",
    "infrastructure/sql-journal-repository.ts", "infrastructure/expo-go-journal-repository.ts",
    "ui/JournalListScreen.tsx",
    "ui/JournalEditorScreen.tsx", "ui/JournalDetailScreen.tsx",
    "ui/JournalEntryEditorScreen.tsx", "ui/JournalPeriodReviewScreen.tsx"
  ];
  for (const file of files) {
    const source = readFileSync(join(root, file), "utf8");
    expect(source).not.toMatch(/\bfetch\s*\(|\bconsole\.|analytics|gateway/iu);
  }
});

test("retired journal routes no longer read private records or prompt for login", () => {
  const appRoot = join(__dirname, "../../../app/journal");
  const detailRoute = readFileSync(join(appRoot, "[id].tsx"), "utf8");
  const listRoute = readFileSync(join(appRoot, "../(tabs)/journal.tsx"), "utf8");

  for (const route of [detailRoute, listRoute]) {
    expect(route).toContain("RetiredRoute");
    expect(route).not.toMatch(/JournalService|JournalRouteGate|JournalListScreen|useFocusEffect|auth\/email/u);
  }
});

test("root preserves local account data access while journal links are closed", () => {
  const appRoot = join(__dirname, "../../../app");
  const rootLayout = readFileSync(join(appRoot, "_layout.tsx"), "utf8");
  const journalLayout = readFileSync(join(appRoot, "journal/_layout.tsx"), "utf8");

  expect(rootLayout).toContain("JournalAccessProvider");
  expect(rootLayout).toMatch(/<AuthProvider[\s\S]*<JournalAccessProvider>[\s\S]*<\/JournalAccessProvider>[\s\S]*<\/AuthProvider>/u);
  expect(journalLayout).toContain("RetiredRoute");
});
