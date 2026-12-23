import { expect, it, vi } from "vitest";
import { formatWorkerLog } from "../src/index";
import { createCaveRecorder } from "../src/services/cave-metrics";

const suggestions = {
  event: "suggestions", initialAccepted: 1, initialRejected: 2, retried: 1,
  retryAccepted: 2, retryRejected: 0, shown: 3,
};

it("emits only anonymous enumerated outcomes and bounded suggestion counts, even in measurement mode", () => {
  const lines: unknown[] = [];
  const record = createCaveRecorder(line => lines.push(JSON.parse(formatWorkerLog(line, "test-marker"))));
  record({ stage: "initial", outcome: "safety", reply: "private", event: "override", id: "private" });
  record({ stage: "rewrite", outcome: "cancelled", measurementId: "private" });
  record({ stage: "fallback", outcome: "generated" });
  record({ ...suggestions, text: "private", retryRejected: 999, id: "private" });
  expect(lines).toEqual([
    { event: "cave.chat", stage: "initial", outcome: "safety" },
    { event: "cave.chat", stage: "rewrite", outcome: "cancelled" },
    { event: "cave.chat", stage: "fallback", outcome: "generated" },
    { ...suggestions, event: "cave.suggestions", retryRejected: 3 },
  ]);
  expect(JSON.parse(formatWorkerLog('{"event":"other"}', "test-marker"))).toEqual({
    event: "other", measurementId: "test-marker",
  });
});

it("rejects unknown, inherited and malformed metric values without invoking getters", () => {
  const logger = vi.fn();
  const record = createCaveRecorder(logger);
  const getter = vi.fn(() => "initial");
  record(Object.create({ stage: "initial", outcome: "accepted" }));
  record(Object.defineProperty({ outcome: "accepted" }, "stage", { get: getter }));
  record({ stage: "__proto__", outcome: "error" });
  record({ stage: "initial", outcome: "private" });
  record({ ...suggestions, retried: 2 });
  record({ stage: "suggestions", outcome: "accepted" });
  record({ event: "suggestions", shown: 1 });
  for (const shown of [-1, 4, NaN, Infinity, 1.5, "2"]) record({ ...suggestions, shown });
  expect(getter).not.toHaveBeenCalled();
  expect(logger).not.toHaveBeenCalled();
});

it("isolates both thrown and rejected writes", async () => {
  const logger = vi.fn().mockImplementationOnce(() => { throw new Error(); }).mockRejectedValueOnce(new Error());
  const record = createCaveRecorder(logger);
  record({ stage: "initial", outcome: "error" });
  record({ stage: "rewrite", outcome: "timeout" });
  await Promise.resolve();
  expect(logger).toHaveBeenCalledTimes(2);
});
