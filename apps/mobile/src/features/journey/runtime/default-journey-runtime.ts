import * as ExpoClipboard from "expo-clipboard";
import Constants from "expo-constants";

import { createEncryptedDatabaseManager } from "../../../core/storage/database";
import { SqlAppearancePreferencesRepository } from "../../../core/design/appearance-preferences";
import { deleteAllData as deleteAllLocalData } from "../../../core/privacy/delete-all-data";
import type { ClipboardAdapter } from "../application/page-controllers";
import type { ExpoJourneyAdapters } from "../infrastructure/expo-journey-adapters";
import {
  SqlCommunicationCardRepository,
  SqlJourneyDraftRepository
} from "../infrastructure/sql-journey-draft-repository";
import { SqlAppShellStateRepository } from "../../shell/infrastructure/sql-app-shell-state-repository";
import {
  journeyDraftReviewPayloadCodec,
  SqlReviewHistoryRepository
} from "../../reviews/infrastructure/sql-review-history-repository";
import { SqlLocalDataRepository } from "../../../core/storage/local-data-repository";
import type { JourneyDraft } from "../domain/types";
import { SqlJourneyTransactionRepository } from "../infrastructure/sql-journey-transaction-repository";
import { SqlAssistantHistoryRepository } from "../../assistant/history/sql-assistant-history-repository";
import { SqlMemoryPersistence } from "../../memory-storage/persistence";
import { SqlRoomHistoryRepository } from "../../rooms/history/sql-room-history-repository";
import { SqlJournalRepository } from "../../journal/infrastructure/sql-journal-repository";
import type { AccountProfileRepository } from "../../account/infrastructure/account-profile-repository";
import { createExpoAccountProfileRepository } from "../../account/infrastructure/expo-account-profile-dependencies";
import type { JournalRepository } from "../../journal/infrastructure/journal-repository";
import { SqlPreferenceCardRepository } from "../../explore/sql-preference-card-repository";
import { createExpoGoJournalRepository as createDefaultExpoGoJournalRepository } from "../../journal/infrastructure/expo-go-journal-repository";
import {
  composeJourneyRuntime,
  createJourneyRuntime,
  type JourneyRuntime
} from "./journey-runtime";

export type NativeAdapterLoader = () => Promise<ExpoJourneyAdapters>;

type CompositionDependencies = {
  executionEnvironment: string;
  clipboard: ClipboardAdapter;
  createId(): string;
  now(): string;
  loadNativeAdapters: NativeAdapterLoader;
  createExpoGoJournalRepository?: () => Promise<JournalRepository>;
  accountProfiles?: Pick<AccountProfileRepository, "clearAll">;
};

export function createComposedJourneyRuntime({
  executionEnvironment,
  clipboard,
  createId,
  now,
  loadNativeAdapters,
  createExpoGoJournalRepository = async () => createDefaultExpoGoJournalRepository(),
  accountProfiles = { clearAll: async () => undefined },
}: CompositionDependencies): Promise<JourneyRuntime> {
  return createJourneyRuntime({
    executionEnvironment,
    clipboard,
    createId,
    now,
    deleteAdditionalStorage: () => accountProfiles.clearAll(),
    createExpoGoJournalRepository,
    createNativeRuntime: async () => {
      const adapters = await loadNativeAdapters();
      const database = createEncryptedDatabaseManager({
        native: adapters.native,
        files: adapters.files,
        secrets: adapters.secrets
      });
      const memoryPersistence = new SqlMemoryPersistence(database);
      const deleteStorage = () => deleteAllLocalData({ accountProfiles, database, secrets: adapters.secrets });
      if (await adapters.secrets.hasPendingLocalDataDeletion()) {
        await memoryPersistence.withStorageDeletion(deleteStorage);
      }
      const transactions = new SqlJourneyTransactionRepository(database);
      const runtime = composeJourneyRuntime({
        mode: "native-secure",
        persistence: "sqlcipher-secure-store",
        journalPersistence: "sqlcipher",
        drafts: new SqlJourneyDraftRepository(database),
        cards: new SqlCommunicationCardRepository(database),
        preferenceCards: new SqlPreferenceCardRepository(database),
        shellState: new SqlAppShellStateRepository(database),
        reviewHistory: new SqlReviewHistoryRepository<JourneyDraft>(
          database,
          journeyDraftReviewPayloadCodec
        ),
        adultDeclaration: adapters.secrets,
        appearancePreferences: new SqlAppearancePreferencesRepository(database),
        journal: new SqlJournalRepository(database),
        assistantHistory: new SqlAssistantHistoryRepository(database),
        memoryPersistence,
        deletedAccounts: adapters.secrets.deletedAccounts,
        roomHistory: new SqlRoomHistoryRepository(database),
        privacySettings: new SqlLocalDataRepository(database),
        saveVersionedDraft: (draft, active) => transactions.saveActive(draft, active),
        completeJourney: (transaction) => transactions.complete(transaction),
        branchReview: (transaction) => transactions.branch(transaction),
        deleteStorage,
        clipboard: adapters.clipboard,
        createId,
        now
      });
      for (const owner of await adapters.secrets.deletedAccounts?.list() ?? []) {
        await runtime.clearDeletedAccountData(owner);
      }
      return runtime;
    }
  });
}

let idSequence = 0;

export function createExpoJourneyRuntime(): Promise<JourneyRuntime> {
  const accountProfiles = createExpoAccountProfileRepository();
  const clipboard: ClipboardAdapter = {
    async setStringAsync(value) {
      await ExpoClipboard.setStringAsync(value);
    }
  };
  return createComposedJourneyRuntime({
    executionEnvironment: Constants.executionEnvironment,
    clipboard,
    createId: () => `${Constants.sessionId}:journey:${++idSequence}`,
    now: () => new Date().toISOString(),
    accountProfiles,
    loadNativeAdapters: async () => {
      const { createExpoJourneyAdapters } = await import("../infrastructure/expo-journey-adapters");
      return createExpoJourneyAdapters();
    }
  });
}
