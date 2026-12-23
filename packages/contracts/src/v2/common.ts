import { z } from "zod";

export const Id = z.string().uuid();
export const Timestamp = z.string().datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)));
export const Envelope = { contractVersion: z.literal("2"), requestId: Id };
