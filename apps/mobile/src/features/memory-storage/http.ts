import {
  MemorySyncRequestSchema,
  MemorySyncResponseSchema,
  type MemorySyncRequest,
  type MemorySyncResponse,
} from "@cave/contracts/v2";
import { isAllowedGatewayUrl } from "../../config/gateway";

export type MemoryConnection = {
  baseUrl: string;
  /** Pass AuthProvider.getAssistantAccessToken directly. It checks the account across refresh. */
  getAccessToken(accountId: string): Promise<string>;
  fetch?: typeof globalThis.fetch;
};

function endpoint(baseUrl: string) {
  if (!isAllowedGatewayUrl(baseUrl, __DEV__)) throw new Error("memory-endpoint-invalid");
  return new URL(baseUrl).origin + "/v2/memories/sync";
}

export async function sendPage(
  { baseUrl, getAccessToken, fetch = globalThis.fetch }: MemoryConnection,
  accountId: string,
  request: MemorySyncRequest,
  signal: AbortSignal,
  isCurrent: () => boolean,
): Promise<MemorySyncResponse | null> {
  const checked = MemorySyncRequestSchema.safeParse(request);
  if (!checked.success) throw new Error("memory-request-invalid");
  const url = endpoint(baseUrl);
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, 15_000);
  signal.addEventListener("abort", abort);
  try {
    const token = await getAccessToken(accountId);
    if (!token || signal.aborted || controller.signal.aborted) throw new Error();
    if (!isCurrent()) return null;
    const response = await fetch(url, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(checked.data),
      signal: controller.signal,
    });
    if (!response.ok || response.redirected) throw new Error();
    const parsed = MemorySyncResponseSchema.safeParse(await response.json());
    if (signal.aborted || controller.signal.aborted || !parsed.success ||
        parsed.data.ownerAccountId !== accountId || parsed.data.requestId !== request.requestId) {
      throw new Error();
    }
    return parsed.data;
  } catch {
    // Never relay transport, server or validation errors that may contain private data.
    throw new Error("memory-sync-unavailable");
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}
