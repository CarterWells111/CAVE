import { act, render } from "@testing-library/react-native";

import DeleteAccountRoute from "../../../app/auth/delete-account";

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockHasHistory = false;
const mockClearCurrentAccount = jest.fn(async () => undefined);
const mockClearDeletedAccountData = jest.fn(async () => undefined);
const mockEnsureDeletionCleanup = jest.fn(async () => false);
const mockAuth = {
  status: "signedIn",
  accountId: "account-a",
  createAccountDeletionIdempotencyKey: jest.fn(),
  deleteAccount: jest.fn(),
  requestAccountDeletionChallenge: jest.fn(),
  verifyAccountDeletionChallenge: jest.fn(),
};
let mockDeletionAccountId = "account-a";
jest.mock("../account/runtime/account-journal-deletion-context", () => ({
  useOptionalAccountJournalDeletion: () => ({
    accountId: mockDeletionAccountId,
    clearDeletedAccountData: mockClearDeletedAccountData,
  }),
}));
let capturedProps: Record<string, unknown> | undefined;

jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  Redirect: () => null,
  useRouter: () => ({ back: mockBack, canGoBack: () => mockHasHistory, replace: mockReplace }),
}));

jest.mock("./runtime/AuthProvider", () => ({
  useAuth: () => mockAuth,
}));

jest.mock("../journal/runtime/JournalAccessProvider", () => ({
  useJournalAccess: () => ({
    clearCurrentAccount: mockClearCurrentAccount,
    ensureDeletionCleanup: mockEnsureDeletionCleanup,
    journalPersistence: "sqlcipher",
  }),
}));

jest.mock("./ui/DeleteAccountScreen", () => ({
  DeleteAccountScreen: (props: Record<string, unknown>) => {
    capturedProps = props;
    return null;
  },
}));

beforeEach(() => {
  capturedProps = undefined;
  mockAuth.status = "signedIn";
  mockAuth.accountId = "account-a";
  mockHasHistory = false;
  mockDeletionAccountId = "account-a";
  jest.clearAllMocks();
});

test("将当前账户的本机手记删除能力与持久化模式传给账户删除页", () => {
  render(<DeleteAccountRoute />);

  expect(capturedProps?.onClearCurrentAccountJournal).toBe(mockClearCurrentAccount);
  expect(capturedProps?.onEnsureJournalCleanup).toBe(mockEnsureDeletionCleanup);
  expect(capturedProps?.journalPersistence).toBe("sqlcipher");
});

test("passes a deferred, owner-bound cleanup to the remote deletion operation", async () => {
  render(<DeleteAccountRoute />);
  const remove = capturedProps?.onDeleteAccount as (grant: string, key: string) => Promise<void>;
  mockAuth.deleteAccount.mockRejectedValueOnce(new Error("synthetic-offline"));
  await expect(remove("grant", "key")).rejects.toThrow("synthetic-offline");
  expect(mockClearDeletedAccountData).not.toHaveBeenCalled();
  await act(async () => { await remove("grant", "key"); });
  expect(mockAuth.deleteAccount).toHaveBeenCalledTimes(2);
  for (const call of mockAuth.deleteAccount.mock.calls) {
    expect(call).toEqual(["grant", "key", { accountId: "account-a", clearDeletedAccountData: mockClearDeletedAccountData }]);
  }
  expect(mockClearDeletedAccountData).not.toHaveBeenCalled();
});

test("refuses a stale account deletion capability before touching either account", async () => {
  mockDeletionAccountId = "account-b";
  render(<DeleteAccountRoute />);
  await expect((capturedProps?.onDeleteAccount as (grant: string, key: string) => Promise<void>)("grant", "key"))
    .rejects.toThrow("account-deletion-unavailable");
  expect(mockClearDeletedAccountData).not.toHaveBeenCalled();
  expect(mockAuth.deleteAccount).not.toHaveBeenCalled();
});

test.each(["signedOut", "loading"])("does not expose deletion controls when %s", status => {
  mockAuth.status = status;
  render(<DeleteAccountRoute />);
  expect(capturedProps).toBeUndefined();
  expect(mockAuth.requestAccountDeletionChallenge).not.toHaveBeenCalled();
  expect(mockAuth.deleteAccount).not.toHaveBeenCalled();
});

test.each([true, false])("cancel respects history and safely exits a cold link, history=%s", hasHistory => {
  mockHasHistory = hasHistory;
  render(<DeleteAccountRoute />);
  (capturedProps?.onBack as () => void)();
  if (hasHistory) {
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  } else {
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/(tabs)");
  }
  expect(mockAuth.deleteAccount).not.toHaveBeenCalled();
});
