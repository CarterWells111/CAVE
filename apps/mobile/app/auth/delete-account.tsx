import { Redirect, useRouter } from "expo-router";

import { StartupScreen } from "../../src/core/ui/StartupScreen";
import { backOrHome } from "../../src/features/shell/ui/safe-navigation";
import { useOptionalAccountJournalDeletion } from "../../src/features/account/runtime/account-journal-deletion-context";
import { useAuth } from "../../src/features/auth/runtime/AuthProvider";
import { DeleteAccountScreen } from "../../src/features/auth/ui/DeleteAccountScreen";
import { useJournalAccess } from "../../src/features/journal/runtime/JournalAccessProvider";

export default function DeleteAccountRoute() {
  const router = useRouter();
  const auth = useAuth();
  const journalAccess = useJournalAccess();
  const accountDeletion = useOptionalAccountJournalDeletion();
  if (auth.status === "loading") return <StartupScreen />;
  if (auth.status === "signedOut" || !auth.accountId) return <Redirect href="/auth/email" />;
  return <DeleteAccountScreen
    key={auth.accountId}
    createIdempotencyKey={auth.createAccountDeletionIdempotencyKey}
    onBack={() => backOrHome(router)}
    onClearCurrentAccountJournal={journalAccess.clearCurrentAccount}
    onEnsureJournalCleanup={journalAccess.ensureDeletionCleanup}
    onComplete={() => router.replace("/settings")}
    onDeleteAccount={async (deletionGrant, idempotencyKey) => {
      if (accountDeletion === null || accountDeletion.accountId !== auth.accountId) throw new Error("account-deletion-unavailable");
      await auth.deleteAccount(deletionGrant, idempotencyKey, {
        accountId: accountDeletion.accountId,
        clearDeletedAccountData: accountDeletion.clearDeletedAccountData,
      });
    }}
    onRequestChallenge={auth.requestAccountDeletionChallenge}
    onVerifyChallenge={auth.verifyAccountDeletionChallenge}
    journalPersistence={journalAccess.journalPersistence}
  />;
}
