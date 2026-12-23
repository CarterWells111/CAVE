import { randomUUID } from "node:crypto";
import { act, render, waitFor } from "@testing-library/react-native";
import type { MemoryCard, MemorySyncRequest, MemorySyncResponse } from "@cave/contracts/v2";
import { caveV2Examples } from "@cave/contracts/v2/examples";
import DeleteAccountRoute from "../../../app/auth/delete-account";
import { createSqliteFileHarness } from "../../test/storage/sqlite-file-harness";
import { JournalAccessProvider } from "../journal/runtime/JournalAccessProvider";
import { createComposedJourneyRuntime } from "../journey/runtime/default-journey-runtime";
import { JourneyRuntimeProvider, useOptionalJourneyRuntime } from "../journey/runtime/JourneyRuntimeProvider";
import { createMemoryStore, SqlMemoryPersistence } from "../memory-storage";
import { createAuthApiClient } from "./infrastructure/auth-api-client";
import type { AuthSessionRecord } from "./infrastructure/auth-session-store";
import { AuthProvider, useAuth, type AuthDependencies } from "./runtime/AuthProvider";

jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  Redirect: () => null,
  useRouter: () => ({ back: jest.fn(), replace: jest.fn() }),
}));

type Remove = (grant: string, key: string) => Promise<void>;
let mockRemove: Remove | undefined;
jest.mock("./ui/DeleteAccountScreen", () => ({
  DeleteAccountScreen: ({ onDeleteAccount }: { onDeleteAccount: Remove }) => {
    mockRemove = onDeleteAccount;
    return null;
  },
}));

const { syncResponse } = caveV2Examples;
const card = syncResponse.changes[0] as MemoryCard;
const { ownerAccountId: owner, id, createdAt } = card;
const other = randomUUID();
const second = { ...card, id: randomUUID() };
const baseUrl = "https://synthetic.example.test";
let file: ReturnType<typeof createSqliteFileHarness>;
beforeEach(() => { file = createSqliteFileHarness(); mockRemove = undefined; });
afterEach(() => { file.cleanup(); });

async function setup(authorized = false) {
  if (authorized) await file.secrets().recordAdultDeclaration();
  const clipboard = { setStringAsync: async () => undefined };
  const createRuntime = () => createComposedJourneyRuntime({
    executionEnvironment: "standalone", createId: randomUUID, now: () => createdAt, clipboard,
    loadNativeAdapters: async () => ({ native: file.native, files: file.files, secrets: file.secrets(), clipboard }),
  });
  const runtime = await createRuntime();
  const persistence = runtime.memoryPersistence;
  for (const account of [owner, other]) {
    await persistence.transact(account, state => {
      state.cards = [card, second].map(item => ({ ...item, ownerAccountId: account }));
    });
    await runtime.assistantHistory.save(account, {
      id, title: "synthetic", journeyId: id, createdAt, updatedAt: createdAt, turns: [],
    });
    await runtime.roomHistory.save(account, {
      id, roomId: id, occurredAt: createdAt, scenarioId: "first-overnight",
      action: "created", timeKind: "action", myAnswers: {},
    });
  }

  const deleteAccount = jest.fn(async () => undefined);
  const record = { accountId: owner, refreshToken: "synthetic", refreshExpiresAt: "2026-06-01T00:00:00Z" };
  let session: AuthSessionRecord | null = record;
  const dependencies: AuthDependencies = {
    api: {
      ...createAuthApiClient({ baseUrl, fetch: async () => { throw new Error("unexpected-request"); } }),
      deleteAccount,
      refresh: async () => ({
        contractVersion: "1", requestId: randomUUID(), account: { id: owner },
        session: {
          refreshToken: record.refreshToken, refreshExpiresAt: record.refreshExpiresAt,
          accessToken: "synthetic-access", accessExpiresAt: record.refreshExpiresAt,
        },
      }),
    },
    createRequestId: randomUUID, getInstallationToken: async () => "synthetic", now: () => Date.parse(createdAt),
    sessionStore: {
      load: async () => session,
      save: async next => { session = next; },
      clear: async () => { session = null; },
    },
  };
  let auth!: ReturnType<typeof useAuth>;
  let journey: ReturnType<typeof useOptionalJourneyRuntime> = null;
  function Route() {
    auth = useAuth();
    journey = useOptionalJourneyRuntime();
    return auth.status === "signedIn" ? <DeleteAccountRoute /> : null;
  }
  const mount = (current: typeof runtime) => render(
    <AuthProvider dependencies={dependencies}>
      <JourneyRuntimeProvider createRuntime={async () => current}>
        <JournalAccessProvider><Route /></JournalAccessProvider>
      </JourneyRuntimeProvider>
    </AuthProvider>,
  );
  const view = mount(runtime);
  await waitFor(() => expect(mockRemove).toBeDefined());
  async function restart() {
    view.unmount();
    mockRemove = undefined;
    await file.manager().close();
    const next = await createRuntime();
    mount(next);
    await waitFor(() => expect(mockRemove).toBeDefined());
    return next.memoryPersistence;
  }
  function store(handle: typeof persistence, handleRequest: (request: MemorySyncRequest) => Promise<MemorySyncResponse["changes"]>) {
    return createMemoryStore({
      persistence: handle, accountId: owner, getAccessToken: auth.getAssistantAccessToken, baseUrl,
      createRequestId: randomUUID,
      fetch: async (_, init) => {
        const request: MemorySyncRequest = JSON.parse(String(init?.body));
        const changes = await handleRequest(request);
        return { ok: true, json: async () => ({ ...syncResponse, requestId: request.requestId, changes }) } as Response;
      },
    });
  }
  return {
    runtime, persistence, store, restart, createRuntime, deleteAccount,
    status: () => auth.status,
    wipe: () => {
      if (!journey) throw new Error("missing-runtime");
      return journey.deleteAllData();
    },
  };
}

test("failed deletion keeps offline denials, local history and the active store through retry and SQLite reopen", async () => {
  const { runtime, persistence, store, restart, deleteAccount, status } = await setup();
  const offline = store(persistence, async () => { throw new Error("offline"); });
  await offline.mutate({ kind: "set-access", id, baseVersion: 1, aiEnabled: false });
  await offline.mutate({ kind: "delete", id: second.id, baseVersion: 1 });
  await expect(offline.sync()).rejects.toThrow("memory-sync-unavailable");
  const snapshot = await persistence.read(owner);
  expect(snapshot.pending).toHaveLength(2);
  deleteAccount.mockRejectedValueOnce(new Error("remote-failed"));
  await act(async () => { await expect(mockRemove!("grant", "key")).rejects.toThrow("remote-failed"); });
  expect(status()).toBe("signedIn");
  expect(await persistence.read(owner)).toEqual(snapshot);
  expect(await offline.list()).toEqual([expect.objectContaining({ id, aiEnabled: false })]);
  expect(await runtime.assistantHistory.list(owner)).toHaveLength(1);
  expect(await runtime.roomHistory.list(owner)).toHaveLength(1);
  offline.invalidate();
  const reopened = await restart();
  expect(await reopened.read(owner)).toEqual(snapshot);
  const sent: MemorySyncRequest[] = [];
  const online = store(reopened, async request => {
    sent.push(request);
    const change = request.mutations[0];
    if (change?.kind === "delete") return [{ ownerAccountId: owner, id: second.id, version: 2, deletedAt: createdAt }];
    if (change?.kind === "set-access") return [{ ...card, version: 2, aiEnabled: false }];
    return [card, second]; // A delayed replica still advertises both as enabled.
  });
  await online.sync();
  expect(sent.flatMap(request => request.mutations)).toEqual(snapshot.pending);
  expect(sent[0]?.requestId).toBe(snapshot.retry[0]?.requestId);
  expect((await reopened.read(owner)).pending).toEqual([]);
  expect(await online.list()).toEqual([expect.objectContaining({ id, aiEnabled: false })]);
  expect(await online.listForAI()).toEqual([]);
});

test("successful deletion fences late pulls and clears only the confirmed account on disk", async () => {
  const { runtime, persistence, store, status } = await setup();
  const untouched = await persistence.read(other);
  let release!: () => void;
  const response = new Promise<void>(resolve => { release = resolve; });
  const started = jest.fn();
  const active = store(persistence, async () => {
    started();
    await response;
    return [{ ...card, version: 3 }];
  });
  const pull = active.sync();
  await waitFor(() => expect(started).toHaveBeenCalled());
  await act(async () => { await mockRemove!("grant", "key"); });
  expect(status()).toBe("signedOut");
  release();
  await expect(pull).rejects.toThrow();
  await expect(active.list()).rejects.toThrow("memory-invalidated");
  await file.manager().close();
  const reopened = new SqlMemoryPersistence(file.manager());
  expect(await reopened.read(owner)).toMatchObject({ cards: [], pending: [], tombstones: [], retry: [], cursor: null });
  expect(await reopened.read(other)).toEqual(untouched);
  for (const history of [runtime.assistantHistory, runtime.roomHistory]) {
    expect(await history.list(owner)).toEqual([]);
    expect(await history.list(other)).toHaveLength(1);
  }
});

test("after a confirmed deletion, a failed SQLite erase resumes on launch for that owner only", async () => {
  const { persistence, createRuntime, status } = await setup();
  const untouched = await persistence.read(other);
  file.setFault((operation, sql) => {
    if (operation === "run" && sql.includes("DELETE FROM memory_sync_state")) throw new Error("synthetic-disk");
  });
  await act(async () => { await expect(mockRemove!("grant", "key")).rejects.toThrow("account-cleanup-incomplete"); });
  expect(status()).toBe("signedOut");
  expect(await file.secrets().deletedAccounts?.list()).toEqual([owner]);
  file.setFault();
  await file.manager().close();
  const next = await createRuntime();
  expect((await next.memoryPersistence.read(owner)).cards).toEqual([]);
  expect(await next.memoryPersistence.read(other)).toEqual(untouched);
  expect(await file.secrets().deletedAccounts?.list()).toEqual([]);
});

test.each([false, true])("a late account deletion respects a full local wipe (intent write failure: %s)", async fail => {
  const { deleteAccount, wipe, persistence } = await setup(true);
  let release!: () => void;
  const remote = new Promise<void>(resolve => { release = resolve; });
  deleteAccount.mockImplementationOnce(async () => { await remote; });
  const deleting = mockRemove!("grant", "key");
  await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(1));
  if (fail) file.setFault(operation => { if (operation === "secret-set") throw new Error("synthetic-intent"); });
  await act(async () => {
    if (fail) await expect(wipe()).rejects.toThrow("record-intent");
    else await wipe();
  });
  file.setFault();
  const opens = file.events.filter(event => event === "open").length;
  release();
  await act(async () => { await deleting; });
  if (fail) {
    expect((await persistence.read(owner)).cards).toEqual([]);
    expect((await persistence.read(other)).cards).toHaveLength(2);
  } else {
    expect(file.events.filter(event => event === "open")).toHaveLength(opens);
    expect(await file.files.databaseExists()).toBe(false);
  }
});
