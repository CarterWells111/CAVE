import type { SecretRepository } from "./types";

export const SECRET_NAMES = {
  databaseKey: "db.key.v1",
  installationToken: "installation.token.v1",
  adultDeclaration: "adult.declaration.v1",
  deletionPending: "local-data.deletion-pending.v1",
  deletedAccounts: "deleted-accounts.cleanup.v1",
  authSession: "auth.session.v1"
} as const;

const ADULT_DECLARATION_VALUE = "confirmed";
const DELETION_PENDING_VALUE = "pending";

const DEVICE_ONLY_OPTIONS = {
  keychainAccessible: "AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY"
} as const;

export interface SecureStoreAdapter {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(
    key: string,
    value: string,
    options: typeof DEVICE_ONLY_OPTIONS
  ): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface DatabaseSecretRepository extends SecretRepository {
  deletedAccounts?: {
    list(): Promise<string[]>;
    setPending(owner: string, pending: boolean): Promise<void>;
  };
  getDatabaseKey(): Promise<string | null>;
  deleteDatabaseKey(): Promise<void>;
  hasAdultDeclaration(): Promise<boolean>;
  recordAdultDeclaration(): Promise<void>;
  deleteAdultDeclaration(): Promise<void>;
  hasPendingLocalDataDeletion(): Promise<boolean>;
  recordPendingLocalDataDeletion(): Promise<void>;
  clearPendingLocalDataDeletion(): Promise<void>;
  deleteInstallationToken(): Promise<void>;
  deleteAuthSession(): Promise<void>;
}

type SecretRepositoryDependencies = {
  secureStore: SecureStoreAdapter;
  randomBytes(length: number): Uint8Array | Promise<Uint8Array>;
};

type ExpoSecureStoreModule = {
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: unknown;
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string, options: { keychainAccessible: unknown }): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function encodeBase64(bytes: Uint8Array): string {
  let encoded = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    const bits = (first << 16) | ((second ?? 0) << 8) | (third ?? 0);
    encoded += BASE64_ALPHABET[(bits >>> 18) & 63];
    encoded += BASE64_ALPHABET[(bits >>> 12) & 63];
    encoded += second === undefined ? "=" : BASE64_ALPHABET[(bits >>> 6) & 63];
    encoded += third === undefined ? "=" : BASE64_ALPHABET[bits & 63];
  }
  return encoded;
}

export function createExpoSecureStoreAdapter(module: ExpoSecureStoreModule): SecureStoreAdapter {
  return {
    getItemAsync: (key) => module.getItemAsync(key),
    setItemAsync: (key, value) => module.setItemAsync(key, value, {
      keychainAccessible: module.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
    }),
    deleteItemAsync: (key) => module.deleteItemAsync(key)
  };
}

export function systemRandomBytes(length: number): Uint8Array {
  if (typeof crypto === "undefined" || typeof crypto.getRandomValues !== "function") {
    throw new Error("A cryptographically secure random source is required");
  }
  return crypto.getRandomValues(new Uint8Array(length));
}

export function createSecretRepository({
  secureStore,
  randomBytes
}: SecretRepositoryDependencies): DatabaseSecretRepository {
  // This is a post-commit recovery marker, never a request to delete an
  // account. It holds only the owners whose device cleanup is incomplete.
  const deletedAccountsKey = SECRET_NAMES.deletedAccounts;
  async function listDeletedAccounts(): Promise<string[]> {
    const encoded = await secureStore.getItemAsync(deletedAccountsKey);
    if (encoded === null) return [];
    try {
      const owners: unknown = JSON.parse(encoded);
      if (Array.isArray(owners) && owners.every(id => typeof id === "string" &&
        /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu.test(id))) return owners;
    } catch { /* Never surface a malformed SecureStore value. */ }
    throw new Error("account-cleanup-state-invalid");
  }
  let updates = Promise.resolve();
  function updateDeletedAccounts(change: (owners: Set<string>) => void) {
    const update = updates.then(async () => {
      const owners = new Set(await listDeletedAccounts());
      change(owners);
      if (owners.size === 0) await secureStore.deleteItemAsync(deletedAccountsKey);
      else await secureStore.setItemAsync(deletedAccountsKey, JSON.stringify([...owners]), DEVICE_ONLY_OPTIONS);
    });
    updates = update.catch(() => undefined);
    return update;
  }

  async function getOrCreate(name: string): Promise<string> {
    const existing = await secureStore.getItemAsync(name);
    if (existing !== null) return existing;

    const bytes = await randomBytes(32);
    if (bytes.byteLength !== 32) {
      throw new Error("Secret entropy source must return exactly 32 bytes");
    }
    const value = encodeBase64(bytes);
    await secureStore.setItemAsync(name, value, DEVICE_ONLY_OPTIONS);
    return value;
  }

  return {
    deletedAccounts: {
      list: listDeletedAccounts,
      setPending: (owner, pending) => updateDeletedAccounts(owners => {
        if (pending) owners.add(owner);
        else owners.delete(owner);
      }),
    },
    getDatabaseKey: () => secureStore.getItemAsync(SECRET_NAMES.databaseKey),
    getOrCreateDatabaseKey: () => getOrCreate(SECRET_NAMES.databaseKey),
    getOrCreateInstallationToken: () => getOrCreate(SECRET_NAMES.installationToken),
    deleteDatabaseKey: () => secureStore.deleteItemAsync(SECRET_NAMES.databaseKey),
    async hasAdultDeclaration() {
      return await secureStore.getItemAsync(SECRET_NAMES.adultDeclaration)
        === ADULT_DECLARATION_VALUE;
    },
    recordAdultDeclaration: () => secureStore.setItemAsync(
      SECRET_NAMES.adultDeclaration,
      ADULT_DECLARATION_VALUE,
      DEVICE_ONLY_OPTIONS
    ),
    deleteAdultDeclaration: () => secureStore.deleteItemAsync(SECRET_NAMES.adultDeclaration),
    async hasPendingLocalDataDeletion() {
      return await secureStore.getItemAsync(SECRET_NAMES.deletionPending)
        === DELETION_PENDING_VALUE;
    },
    recordPendingLocalDataDeletion: () => secureStore.setItemAsync(
      SECRET_NAMES.deletionPending,
      DELETION_PENDING_VALUE,
      DEVICE_ONLY_OPTIONS
    ),
    async clearPendingLocalDataDeletion() {
      await updates;
      await secureStore.deleteItemAsync(deletedAccountsKey);
      await secureStore.deleteItemAsync(SECRET_NAMES.deletionPending);
    },
    deleteInstallationToken: () => secureStore.deleteItemAsync(
      SECRET_NAMES.installationToken
    ),
    deleteAuthSession: () => secureStore.deleteItemAsync(SECRET_NAMES.authSession),
    async deleteAllSecrets() {
      await secureStore.deleteItemAsync(SECRET_NAMES.adultDeclaration);
      await secureStore.deleteItemAsync(SECRET_NAMES.databaseKey);
      await secureStore.deleteItemAsync(SECRET_NAMES.installationToken);
      await secureStore.deleteItemAsync(SECRET_NAMES.authSession);
      await secureStore.deleteItemAsync(deletedAccountsKey);
    }
  };
}
