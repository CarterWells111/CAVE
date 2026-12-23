import { describe, expect, it } from "vitest";
import * as v2 from "@cave/contracts/v2";
import { caveV2Examples as samples } from "@cave/contracts/v2/examples";

describe("v2 public examples", () => {
  it("keeps fixtures and internal primitives out of the production entry point", () => {
    for (const key of ["caveV2Examples", "Id", "Timestamp", "Envelope"]) expect(v2).not.toHaveProperty(key);
  });

  it("parses each conversation mode and validates the reply against selected memories", () => {
    const { chatRequest: request, chatResponse: response, greetingRequest, reportRequest, history } = samples;
    for (const item of [request, greetingRequest, reportRequest]) {
      expect(v2.ChatRequestSchema.parse(item)).toEqual(item);
    }
    expect(v2.ChatExchangeSchema.parse({ request, response })).toEqual({ request, response });
    expect(v2.ChatHistorySchema.parse(history)).toEqual(history);
    expect(v2.ChatUsageRequestSchema.parse(samples.usageRequest)).toEqual(samples.usageRequest);
    expect(v2.ChatUsageResponseSchema.parse(samples.usageResponse).usage).toEqual(samples.usage);
  });

  it("shows a successful sync followed by a conflict with revoked access", () => {
    const { syncRequest, syncResponse, conflictRequest, conflictResponse } = samples;
    for (const [request, response] of [[syncRequest, syncResponse], [conflictRequest, conflictResponse]] as const) {
      expect(v2.MemorySyncRequestSchema.parse(request)).toEqual(request);
      expect(v2.MemorySyncResponseSchema.parse(response).requestId).toBe(request.requestId);
    }
    expect(conflictResponse.conflicts[0]).toMatchObject({
      id: syncResponse.changes[0]?.id, reason: "access-revoked", current: { version: 2, aiEnabled: false },
    });
  });
});
