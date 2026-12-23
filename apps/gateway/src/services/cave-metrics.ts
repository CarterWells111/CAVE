const bodyOutcomes = new Set([
  "accepted", "invalid", "safety", "references", "refusal", "unavailable", "timeout", "cancelled", "error",
]);
const suggestionCounts = ["initialAccepted", "initialRejected", "retried", "retryAccepted", "retryRejected", "shown"];

function anonymousEntry(fields: Record<string, string | number>) {
  // Only own data properties can contribute. Never forward a caller's object or toJSON.
  const read = (key: string): unknown => Object.getOwnPropertyDescriptor(fields, key)?.value;
  if (read("event") === "suggestions") {
    const counts: Record<string, number> = {};
    for (const key of suggestionCounts) {
      const value = read(key);
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return;
      if (!key.endsWith("Rejected") && value > (key === "retried" ? 1 : 3)) return;
      counts[key] = Math.min(value, 3);
    }
    return { event: "cave.suggestions", ...counts };
  }
  const stage = read("stage");
  const outcome = read("outcome");
  if (stage === "fallback" && outcome === "generated") return { event: "cave.chat", stage, outcome };
  if ((stage === "initial" || stage === "rewrite") && typeof outcome === "string" && bodyOutcomes.has(outcome)) {
    return { event: "cave.chat", stage, outcome };
  }
}

export function createCaveRecorder(logger: (line: string) => unknown) {
  return (fields: Record<string, string | number>): void => {
    try {
      const entry = anonymousEntry(fields);
      if (!entry) return;
      const result = logger(JSON.stringify(entry));
      if (result !== undefined) void Promise.resolve(result).catch(() => undefined);
    } catch {
      // Telemetry must never affect delivery, retry or billing.
    }
  };
}
