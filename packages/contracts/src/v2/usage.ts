import { z } from "zod";
import { Envelope, Timestamp } from "./common";

export const CAVE_V2_ROUTES = {
  chat: "/v2/assistant",
  usage: "/v2/assistant/usage",
  memorySync: "/v2/memories/sync",
} as const;

export const CHAT_DAILY_LIMIT = 50;
export const GREETING_DAILY_LIMIT = 2;
export const GREETING_INTERVAL_MS = 4 * 60 * 60 * 1000;
export const CHAT_COST = { chat: 1, report: 1, greeting: 0, extraction: 0, retrieval: 0 } as const;

function dateFormatter(timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    });
  } catch {
    return null;
  }
}

export const TimeZoneSchema = z.string().max(100).regex(/^[A-Za-z][A-Za-z0-9._+/-]*$/u)
  .refine(zone => dateFormatter(zone) !== null, "Unsupported time zone");
export type TimeZone = z.infer<typeof TimeZoneSchema>;

export const ChatUsageSchema = z.strictObject({
  timeZone: TimeZoneSchema,
  localDate: z.iso.date(),
  used: z.int().min(0).max(CHAT_DAILY_LIMIT),
  limit: z.literal(CHAT_DAILY_LIMIT),
  greetingsUsed: z.int().min(0).max(GREETING_DAILY_LIMIT),
  greetingLimit: z.literal(GREETING_DAILY_LIMIT),
  lastGreetingAt: Timestamp.nullable(),
  resetsAt: Timestamp,
  measuredAt: Timestamp,
}).superRefine((usage, context) => {
  const formatter = dateFormatter(usage.timeZone);
  const measured = Date.parse(usage.measuredAt);
  const reset = Date.parse(usage.resetsAt);
  if (!formatter || !Number.isFinite(measured) || !Number.isFinite(reset)) return;
  const isToday = (instant: number) => {
    const parts = formatter.formatToParts(instant);
    const date = ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value);
    return date.join("-") === usage.localDate;
  };
  if (!isToday(measured)) {
    context.addIssue({ code: "custom", path: ["localDate"], message: "Expected measurement's local date" });
  }
  // Check the calendar transition itself. DST days need not last 24 hours or start at 00:00.
  if (reset <= measured || !isToday(reset - 1) || isToday(reset)) {
    context.addIssue({ code: "custom", path: ["resetsAt"], message: "Expected next local day boundary" });
  }
  const last = usage.lastGreetingAt === null ? null : Date.parse(usage.lastGreetingAt);
  if (last !== null && !Number.isFinite(last)) return;
  if ((last !== null && last > measured)
      || (last !== null && isToday(last)) !== (usage.greetingsUsed > 0)
      || (last !== null && usage.greetingsUsed === 2 && !isToday(last - GREETING_INTERVAL_MS))) {
    context.addIssue({ code: "custom", path: ["lastGreetingAt"], message: "Inconsistent greeting usage" });
  }
});
export type ChatUsage = z.infer<typeof ChatUsageSchema>;

export const ChatUsageRequestSchema = z.strictObject({ ...Envelope, timeZone: TimeZoneSchema });
export type ChatUsageRequest = z.infer<typeof ChatUsageRequestSchema>;
export const ChatUsageResponseSchema = z.strictObject({ ...Envelope, usage: ChatUsageSchema });
export type ChatUsageResponse = z.infer<typeof ChatUsageResponseSchema>;
