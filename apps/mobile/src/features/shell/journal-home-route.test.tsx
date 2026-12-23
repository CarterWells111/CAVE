import { render, screen } from "@testing-library/react-native";
import JournalHomeRoute from "../../../app/(tabs)/journal";
import JournalLayout from "../../../app/journal/_layout";
import JournalEntry from "../../../app/journal/[id]/entry/[entryId]";

const mockRedirect = jest.fn();
jest.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => { mockRedirect(href); return null; },
}));
const mockRead = jest.fn();
jest.mock("../journal/runtime/JournalAccessProvider", () => ({
  useJournalAccess: () => mockRead(),
  useReadyJournalService: () => mockRead(),
}));

test.each([JournalHomeRoute, JournalLayout, JournalEntry])("journal link %# drops private parameters and never mounts a journal", (Route) => {
  jest.clearAllMocks();
  render(<Route />);
  expect(mockRedirect).toHaveBeenCalledWith("/(tabs)");
  expect(screen.queryByText(/手记|登录/u)).toBeNull();
  expect(mockRead).not.toHaveBeenCalled();
});
