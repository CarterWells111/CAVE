import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { useEffect } from "react";
import { DatabaseRecoveryRequiredError } from "../../../core/storage/database";
import { createJourneyDraft } from "../domain/types";
import { prepareFirstOvernight } from "../../shell/application/journey-entry";

import { InMemoryCommunicationCardRepository, InMemoryJourneyDraftRepository } from "../infrastructure/in-memory-journey-repositories";
import { composeJourneyRuntime } from "./journey-runtime";
import { JourneyRuntimeProvider, useAdultDeclaration, useOptionalJourneyRuntime } from "./JourneyRuntimeProvider";

let mockPreferences = {
  ready: true, initialized: true, owner: "account-a" as string | null,
  syncStatus: "saved" as "saved" | "pending" | "syncing" | "error",
  preferences: { ageConfirmed: true, addressPreference: "妳" as "你" | "妳" | null },
  initialize: jest.fn(async () => undefined), change: jest.fn(), clear: jest.fn(), retry: jest.fn(), error: false,
};
let mockAuthStatus: "signedIn" | "offline" = "signedIn";
jest.mock("../../auth/runtime/AuthProvider", () => ({
  useOptionalAuth: () => mockPreferences.owner === null
    ? { status: "signedOut" }
    : { status: mockAuthStatus, accountId: mockPreferences.owner },
}));
jest.mock("../../account/runtime/AccountPreferencesProvider", () => ({ useOptionalAccountPreferences: () => mockPreferences }));
let captured: ReturnType<typeof useOptionalJourneyRuntime>;
let renderedStatuses: string[] = [];
function Probe() {
  useEffect(() => () => { captured = null; }, []);
  captured = useOptionalJourneyRuntime();
  const adult = useAdultDeclaration();
  renderedStatuses.push(adult.status);
  return <Text>{adult.status}:{captured?.snapshot?.addressPreference ?? "none"}</Text>;
}
function setup(declared = false, drafts = new InMemoryJourneyDraftRepository()) {
  const runtime = composeJourneyRuntime({
    mode: "expo-go-demo", persistence: "memory-only", drafts, cards: new InMemoryCommunicationCardRepository(),
    clipboard: { setStringAsync: async () => undefined }, createId: () => "test", now: () => "2026-09-04T10:00:00.000Z",
    adultDeclaration: { hasAdultDeclaration: async () => declared, recordAdultDeclaration: async () => { declared = true; }, deleteAdultDeclaration: async () => { declared = false; }, hasPendingLocalDataDeletion: async () => false },
  });
  const createRuntime = async () => runtime;
  const view = render(<JourneyRuntimeProvider createRuntime={createRuntime}><Probe /></JourneyRuntimeProvider>);
  return { runtime, rerender: () => view.rerender(<JourneyRuntimeProvider createRuntime={createRuntime}><Probe /></JourneyRuntimeProvider>) };
}
beforeEach(() => {
  captured = null;
  renderedStatuses = [];
  mockAuthStatus = "signedIn";
  mockPreferences = { ...mockPreferences, syncStatus: "saved", error: false, ready: true, owner: "account-a", preferences: { ageConfirmed: true, addressPreference: "妳" } };
});

test("does not briefly mount the public homepage while remembered account preferences load", async () => {
  mockPreferences = { ...mockPreferences, ready: false };
  const { rerender } = setup();
  await act(async () => undefined);
  expect(renderedStatuses).toEqual([]);
  mockPreferences = { ...mockPreferences, ready: true };
  await act(async () => { rerender(); });
  await waitFor(() => expect(captured?.snapshot?.ageConfirmed).toBe(true));
  expect(renderedStatuses).not.toContain("public");
});

test("startup still opens the public homepage for a new user", async () => {
  mockPreferences = { ...mockPreferences, owner: null, preferences: { ageConfirmed: false, addressPreference: null } };
  setup();
  expect(await screen.findByText("public:none")).toBeTruthy();
});

test("a provisional age value neither revokes local data nor flashes a gate during initial sync", async () => {
  mockPreferences = { ...mockPreferences, syncStatus: "pending", preferences: { ageConfirmed: false, addressPreference: null } };
  const { runtime, rerender } = setup(true);
  const revoke = jest.spyOn(runtime.adultDeclaration, "deleteAdultDeclaration");
  await act(async () => undefined);
  mockPreferences = { ...mockPreferences, syncStatus: "syncing" };
  await act(async () => { rerender(); });
  expect(screen.getByText("正在打开内界 CAVE…")).toBeTruthy();
  expect(revoke).not.toHaveBeenCalled();
  expect(renderedStatuses).toEqual([]);
  mockPreferences = { ...mockPreferences, syncStatus: "saved", preferences: { ageConfirmed: true, addressPreference: "你" } };
  rerender();
  await screen.findByText("authorized:你");
  expect(renderedStatuses).not.toContain("public");
  mockPreferences = { ...mockPreferences, syncStatus: "syncing" };
  rerender();
  expect(screen.getByText("authorized:你")).toBeTruthy();
});

test.each([["offline", "pending"], ["signedIn", "error"]] as const)(
  "an %s account with %s sync can still launch using saved choices", async (status, syncStatus) => {
    mockAuthStatus = status;
    mockPreferences = { ...mockPreferences, syncStatus };
    setup(true);
    await screen.findByText("authorized:妳");
  },
);

test("restores the draft once on a returning launch and rechecks it after an owner change", async () => {
  const drafts = new InMemoryJourneyDraftRepository();
  await drafts.saveActive({
    ...createJourneyDraft({ id: "remembered", now: "2026-09-01T10:00:00.000Z" }),
    ageConfirmed: true, prefaceRead: true, currentPage: "overnight",
  });
  const { runtime, rerender } = setup(true, drafts);
  const initialize = jest.spyOn(runtime.service, "initialize");
  const pending = jest.spyOn(runtime.adultDeclaration, "hasPendingLocalDataDeletion");
  await screen.findByText("authorized:妳");
  expect(captured?.snapshot).toMatchObject({ id: "remembered", prefaceRead: true, currentPage: "overnight" });
  expect(initialize).toHaveBeenCalledTimes(1);
  expect(pending).toHaveBeenCalledTimes(2);
  mockPreferences = { ...mockPreferences, owner: "account-b", preferences: { ageConfirmed: true, addressPreference: "你" } };
  rerender();
  expect(captured).toBeNull();
  await screen.findByText("authorized:你");
  expect(initialize).toHaveBeenCalledTimes(2);
});

test("a failed preference load offers retry instead of waiting forever", async () => {
  mockPreferences = { ...mockPreferences, ready: false, error: true };
  const { rerender } = setup();
  await screen.findByText("无法验证本机访问状态");
  fireEvent.press(screen.getByRole("button", { name: "重试检查" }));
  expect(mockPreferences.retry).toHaveBeenCalled();
  mockPreferences = { ...mockPreferences, ready: true, error: false };
  await act(async () => { rerender(); });
  await waitFor(() => expect(captured?.snapshot?.ageConfirmed).toBe(true));
});

test("a historical completion needs no cold-start draft and carries through an explicit scenario start", async () => {
  const { runtime } = setup(true);
  const save = jest.spyOn(runtime.drafts, "saveActive");
  const load = jest.spyOn(runtime.shellState, "load").mockResolvedValue({
    initialJourneyId: "completed", initialJourneyCompletedAt: "2026-09-01T10:00:00.000Z",
  });
  await screen.findByText("authorized:none");
  expect(captured?.snapshot).toBeNull();
  expect(save).not.toHaveBeenCalled();
  load.mockRejectedValueOnce(new Error("unavailable"));
  await act(async () => { await expect(prepareFirstOvernight(captured!)).rejects.toThrow("unavailable"); });
  expect(save).not.toHaveBeenCalled();
  await act(async () => {
    await expect(prepareFirstOvernight(captured!)).resolves.toBe("/journey/body-knowledge");
  });
  await waitFor(() => expect(captured?.snapshot).toMatchObject({ ageConfirmed: true, prefaceRead: true }));
  expect((await runtime.drafts.loadActive())?.prefaceRead).toBe(true);
});

test("an unread draft takes precedence over an old completion even after revocation or restart", async () => {
  const drafts = new InMemoryJourneyDraftRepository();
  await drafts.saveActive(createJourneyDraft({ id: "unread", now: "2026-09-01T10:00:00.000Z" }));
  const { runtime } = setup(true, drafts);
  const load = jest.spyOn(runtime.shellState, "load").mockResolvedValue({
    initialJourneyId: "completed", initialJourneyCompletedAt: "2026-09-01T10:00:00.000Z",
  });
  await screen.findByText("authorized:妳");
  expect(captured?.snapshot).toMatchObject({ ageConfirmed: true, prefaceRead: false });
  await act(async () => { await captured!.restart(); });
  expect(captured?.snapshot?.prefaceRead).toBe(false);
  expect(load).not.toHaveBeenCalled();
});

test.each([false, true])("encrypted storage recovery remains an explicit delete path with marker %s", async (declared) => {
  const { runtime } = setup(declared);
  jest.spyOn(runtime.service, "initialize").mockRejectedValueOnce(new DatabaseRecoveryRequiredError("missing-key"));
  const deleteData = jest.spyOn(runtime, "deleteAllData");
  await screen.findByText("本机加密数据需要恢复");
  expect(screen.getByRole("button", { name: "删除全部本机数据" })).toBeTruthy();
  expect(deleteData).not.toHaveBeenCalled();
  expect(captured).toBeNull();
});
test("restores remembered choices without treating the preface as read and keeps them on restart", async () => {
  setup();
  await waitFor(() => expect(captured?.snapshot).toMatchObject({ ageConfirmed: true, addressPreference: "妳", prefaceRead: false }));
  await act(async () => { await captured!.restart(); });
  await waitFor(() => expect(captured?.snapshot).toMatchObject({ ageConfirmed: true, addressPreference: "妳", prefaceRead: false }));
});
test("revoking or changing owner locks immediately while preserving existing journey data", async () => {
  const { runtime, rerender } = setup();
  await waitFor(() => expect(captured?.snapshot?.ageConfirmed).toBe(true));
  const id = runtime.service.getSnapshot()?.id;
  mockPreferences = { ...mockPreferences, preferences: { ageConfirmed: false, addressPreference: "妳" } };
  await act(async () => { rerender(); });
  expect(captured).toBeNull();
  await waitFor(() => expect(runtime.service.getSnapshot()?.ageConfirmed).toBe(false));
  expect(runtime.service.getSnapshot()?.id).toBe(id);
});

test.each([false, true])("unreadable draft offers explicit reset with legacy adult marker %s", async (declared) => {
  const { runtime } = setup(declared);
  jest.spyOn(runtime.service, "initialize").mockResolvedValueOnce("recovery-required");
  const reset = jest.spyOn(runtime.service, "resetJourney");
  await screen.findByText("本机旅程需要恢复");
  expect(reset).not.toHaveBeenCalled();
  expect(captured).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "重置本机旅程" }));
  await waitFor(() => expect(captured?.snapshot).toMatchObject({ ageConfirmed: true, addressPreference: "妳" }));
  expect(reset).toHaveBeenCalledTimes(1);
});
