import { existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { confirmedVersionUpload, uploadWithMemoryKey, verifyCandidateSecrets } from "../scripts/gateway-release.mjs";

const sha = "a".repeat(40);
const accountId = "1".repeat(32);
const worker = "test-gateway";

describe("staging memory key provisioning", () => {
  const key = "MEMORY_ENCRYPTION_KEY_V1";
  const empty = [{ success: true, results: [{ occupied: 0 }] }];
  it.each(["staging", "production"])("keeps the existing key in %s", (env) => {
    const query = vi.fn();
    const upload = vi.fn();
    uploadWithMemoryKey(env, new Set([key]), query, upload);
    expect(query).not.toHaveBeenCalled();
    expect(upload).toHaveBeenCalledExactlyOnceWith([]);
  });
  it("refuses a missing production key even with empty storage", () => {
    const upload = vi.fn();
    expect(() => uploadWithMemoryKey("production", new Set(), () => empty, upload)).toThrow();
    expect(upload).not.toHaveBeenCalled();
  });
  it("refuses to replace a lost key on populated or unverified storage", () => {
    const upload = vi.fn();
    for (const result of [[], [{ success: false }], [{ success: true, results: [] }],
      [{ success: true, results: [{ occupied: 1 }] }]]) {
      expect(() => uploadWithMemoryKey("staging", new Set(), () => result, upload)).toThrow();
    }
    expect(upload).not.toHaveBeenCalled();
  });
  it.each([true, false])("cleans up the private staging upload file even on failure (success=%s)", (ok) => {
    let path = "";
    const query = vi.fn(() => empty);
    const upload = (args: string[]) => {
      path = args[1];
      expect(args).toEqual(["--secrets-file", path]);
      if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
      const values = JSON.parse(readFileSync(path, "utf8"));
      expect(Object.keys(values)).toEqual([key]);
      expect(/^[0-9a-f]{64}$/.test(values[key])).toBe(true);
      if (!ok) throw new Error("upload failed");
      return "uploaded";
    };
    const run = () => uploadWithMemoryKey("staging", new Set(), query, upload, tmpdir());
    if (ok) expect(run()).toBe("uploaded");
    else expect(run).toThrow("upload failed");
    expect(query).toHaveBeenCalledWith(expect.stringMatching(/memory_cards.*memory_sync_receipts/));
    expect(existsSync(path)).toBe(false);
  });
  it("checks uploaded secrets, rejecting plain variables and missing inherited bindings", () => {
    const model = { name: "MODEL_API_KEY", type: "secret_text" };
    const memory = { name: key, type: "secret_text" };
    const check = (...bindings: typeof model[]) => verifyCandidateSecrets({ resources: { bindings } }, [model.name]);
    expect(() => check(model, memory)).not.toThrow();
    expect(() => check(memory)).toThrow();
    expect(() => check(model, { ...memory, type: "plain_text" })).toThrow();
  });
});

const id = "11111111-1111-1111-1111-111111111111";
const version = { id, annotations: { "workers/tag": sha }, metadata: { created_on: "2026-10-04T22:00:00Z" } };
const completed = { status: 0, signal: null, stdout: "Uploaded " + worker + " (4 sec)\nWorker Version ID: " + id + "\n", stderr: "" };
const previewFailure = {
  ...completed, status: 1,
  stderr: "\u001b[31m✘ [ERROR]\u001b[0m A request to the Cloudflare API (/accounts/" + accountId + "/workers/subdomain) failed.\nAuthentication error [code: 10000]\n",
};

describe("completed Worker upload confirmation", () => {
  it("requires the CLI-reported version to match the remote accepted commit even on success", () => {
    expect(confirmedVersionUpload(completed, [version], sha, accountId, worker)).toBe(id);
  });

  it("accepts only the known post-upload preview permission failure with an independently confirmed version", () => {
    expect(confirmedVersionUpload(previewFailure, [version], sha, accountId, worker)).toBe(id);
    expect(() => confirmedVersionUpload(previewFailure, [], sha, accountId, worker)).toThrow();
    expect(() => confirmedVersionUpload(previewFailure, [{ ...version, annotations: { "workers/tag": "b".repeat(40) } }], sha, accountId, worker)).toThrow();
    expect(() => confirmedVersionUpload(previewFailure, [{ ...version, id: "22222222-2222-2222-2222-222222222222" }], sha, accountId, worker)).toThrow();
  });

  it("handles ANSI styling around the completed version marker", () => {
    const colored = { ...previewFailure, stdout: completed.stdout.replace(id, "\u001b[32m" + id + "\u001b[0m") };
    expect(confirmedVersionUpload(colored, [version], sha, accountId, worker)).toBe(id);
  });

  it("handles the known preview diagnostic on either output stream", () => {
    const onStdout = { ...previewFailure, stdout: completed.stdout + previewFailure.stderr, stderr: "" };
    expect(confirmedVersionUpload(onStdout, [version], sha, accountId, worker)).toBe(id);
  });

  it.each([
    { stdout: "" },
    { stdout: completed.stdout + "Worker Version ID: " + id },
    { stdout: completed.stdout.replace(worker, "other-worker") },
    { status: null, signal: "SIGTERM" },
    { status: 2 },
    { stderr: previewFailure.stderr.replace("workers/subdomain", "workers/scripts/" + worker + "/versions") },
    { stderr: previewFailure.stderr.replace(accountId, "2".repeat(32)) },
    { stderr: previewFailure.stderr.replace("10000", "10013") },
    { stderr: previewFailure.stderr + "\n[ERROR] Another upload failure" },
  ])("rejects other errors, interruptions and unconfirmed uploads: %j", (patch) => {
    expect(() => confirmedVersionUpload({ ...previewFailure, ...patch }, [version], sha, accountId, worker)).toThrow();
  });
});
