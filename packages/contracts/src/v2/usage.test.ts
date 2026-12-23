import { describe, expect, it } from "vitest";
import {
  CHAT_COST, ChatUsageRequestSchema, ChatUsageResponseSchema, ChatUsageSchema, TimeZoneSchema, type ChatUsage,
} from "./usage";

const envelope = { contractVersion: "2", requestId: "00000000-0000-4000-8000-000000000001" };
const usage: ChatUsage = {
  timeZone: "Asia/Shanghai", localDate: "2026-05-01",
  measuredAt: "2026-05-01T04:00:00+08:00", resetsAt: "2026-05-01T16:00:00Z",
  used: 50, limit: 50, greetingsUsed: 2, greetingLimit: 2, lastGreetingAt: "2026-04-30T20:00:00Z",
};

describe("v2 account-level chat usage", () => {
  it("charges the same shared budget for conversation and report analysis", () => {
    expect(CHAT_COST).toEqual({ chat: 1, report: 1, greeting: 0, extraction: 0, retrieval: 0 });
    expect(ChatUsageResponseSchema.parse({ ...envelope, usage }).usage).toEqual(usage);
    const request = { ...envelope, timeZone: "UTC" };
    expect(ChatUsageRequestSchema.parse(request)).toEqual(request);
    expect(ChatUsageRequestSchema.safeParse({ ...request, ownerAccountId: envelope.requestId }).success).toBe(false);
    expect(ChatUsageResponseSchema.safeParse({ ...envelope, usage, hour: {} }).success).toBe(false);
    expect(ChatUsageRequestSchema.safeParse({ ...request, contractVersion: "1" }).success).toBe(false);
  });

  it.each(["+08:00", "-03", "UTC+1", "Unknown/Zone", "  UTC"])("rejects invalid time zone %s", timeZone => {
    expect(TimeZoneSchema.safeParse(timeZone).success).toBe(false);
    expect(ChatUsageSchema.safeParse({ ...usage, timeZone }).success).toBe(false);
  });

  it("retains a previous-day greeting across midnight without charging the new day", () => {
    const midnight = {
      ...usage, used: 0, greetingsUsed: 0, measuredAt: "2026-04-30T16:00:00Z",
      lastGreetingAt: "2026-04-30T15:59:59Z",
    };
    expect(ChatUsageSchema.parse(midnight)).toEqual(midnight);
    expect(ChatUsageSchema.safeParse({ ...midnight, lastGreetingAt: midnight.measuredAt }).success).toBe(false);
  });

  it.each([
    ["2026-03-08", "2026-03-08T05:00:00Z", "2026-03-09T04:00:00Z"],
    ["2026-11-01", "2026-11-01T04:00:00Z", "2026-11-02T05:00:00Z"],
  ])("uses the real next midnight on %s in New York", (localDate, measuredAt, resetsAt) => {
    const value = {
      ...usage, timeZone: "America/New_York", localDate, measuredAt, resetsAt, greetingsUsed: 0, lastGreetingAt: null,
    };
    expect(ChatUsageSchema.parse(value)).toEqual(value);
    const after24h = new Date(Date.parse(measuredAt) + 86_400_000).toISOString();
    expect(ChatUsageSchema.safeParse({ ...value, resetsAt: after24h }).success).toBe(false);
  });

  it.each([
    { used: -1 }, { used: 1.5 }, { used: 51 }, { limit: 49 }, { greetingsUsed: 3 }, { greetingLimit: 1 },
    { localDate: "2026-04-30" }, { localDate: "2026-04-31" }, { measuredAt: "invalid" },
    { resetsAt: "2026-05-01T16:00:00.001Z" }, { resetsAt: "2026-05-02T16:00:00Z" },
    { lastGreetingAt: null }, { lastGreetingAt: "2026-04-30T20:00:01Z" },
    { lastGreetingAt: "2026-04-30T19:59:59Z" }, { greetingsUsed: 1, lastGreetingAt: "2026-04-30T15:00:00Z" },
  ])("rejects inconsistent usage %j", patch => {
    expect(ChatUsageSchema.safeParse({ ...usage, ...patch }).success).toBe(false);
  });
});
