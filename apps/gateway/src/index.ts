import {
  createApp,
  createWorkerRateLimitStore,
  type WorkerBindings
} from "./app";
import { D1AuthRepository } from "./auth/d1-auth-repository";
import { D1RoomRepository } from "./rooms/repository";

const AUTH_CLEANUP_BATCH_SIZE = 500;
const AUTH_CLEANUP_MAX_BATCHES = 20;

export async function cleanupAuthMetadata(database: D1Database, now: string): Promise<void> {
  const repository = new D1AuthRepository(database);
  for (let batch = 0; batch < AUTH_CLEANUP_MAX_BATCHES; batch += 1) {
    if (!await repository.cleanupExpired(now, AUTH_CLEANUP_BATCH_SIZE)) return;
  }
  console.warn(JSON.stringify({ event: "auth.cleanup.backlog", batches: AUTH_CLEANUP_MAX_BATCHES }));
}

export async function cleanupExpiredRooms(database: D1Database, now: string): Promise<void> {
  const repository = new D1RoomRepository(database);
  for (let batch = 0; batch < AUTH_CLEANUP_MAX_BATCHES; batch += 1) {
    if (!await repository.cleanupExpired(now, AUTH_CLEANUP_BATCH_SIZE)) return;
  }
  console.warn(JSON.stringify({ event: "rooms.cleanup.backlog", batches: AUTH_CLEANUP_MAX_BATCHES }));
}

export function formatWorkerLog(line: string, measurementId?: string): string {
  if (!measurementId) return line;
  const entry = JSON.parse(line);
  // Anonymous chat counters cannot participate in request correlation.
  if (entry.event === "cave.chat" || entry.event === "cave.suggestions") return line;
  return JSON.stringify({ ...entry, measurementId });
}

const worker = {
  fetch(request, env, context) {
    // Optional, non-secret correlation for an explicitly enabled development measurement.
    const rawMeasurementId = request.headers.get("X-Cave-Measurement-Id") ?? "";
    const measurementId = /^[a-f0-9-]{36}$/u.test(rawMeasurementId) ? rawMeasurementId : undefined;
    const app = createApp(env, {
      rateLimitStore: createWorkerRateLimitStore(env),
      logger(line) {
        console.log(formatWorkerLog(line, measurementId));
      }
    });
    return app.fetch(request, env, context);
  },
  scheduled(_controller, env, context) {
    const now = new Date().toISOString();
    context.waitUntil(Promise.all([
      cleanupAuthMetadata(env.AUTH_DB, now),
      cleanupExpiredRooms(env.AUTH_DB, now),
    ]).then(() => undefined));
  }
} satisfies ExportedHandler<WorkerBindings>;

export default worker;
