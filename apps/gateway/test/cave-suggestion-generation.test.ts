import { caveV2Examples } from "@cave/contracts/v2/examples";
import { expect, it, vi } from "vitest";
import { generateSuggestions } from "../src/services/cave-suggestions";

const { chatRequest, reportRequest } = caveV2Examples;
const current = "怎么提前沟通彼此的期待？";
const reply = "提前沟通时，可以从双方都关心的安排说起，再问问对方的期待。";
const request = { ...chatRequest, includeSuggestions: true, nickname: "小星",
  messages: [{ ...chatRequest.messages[0]!, content: "上一轮" }, { ...chatRequest.messages[0]!, content: current }] };
const valid = ["如果期待不一样呢？", "能陪我练一次沟通吗？", "怎么确认彼此的期待？"];
const base = { request, reply, raw: [valid[0], "助手："], prompt: "原始指令", signal: new AbortController().signal };

it("sends only this exchange, retains good candidates and emits only counts once", async () => {
  const record = vi.fn();
  const complete = vi.fn<Parameters<typeof generateSuggestions>[0]["complete"]>().mockResolvedValue({ suggestions: valid });
  expect(await generateSuggestions({ ...base, complete, record })).toEqual(valid);
  expect(complete).toHaveBeenCalledTimes(1);
  const [prompt, data] = complete.mock.calls[0]!;
  expect(prompt).not.toContain(base.prompt);
  expect(JSON.parse(data)).toEqual({ current, reply });
  expect(record.mock.calls).toEqual([[{ event: "suggestions", initialAccepted: 1, initialRejected: 1,
    retried: 1, retryAccepted: 2, retryRejected: 1, shown: 3 }]]);
});

it("never retries a full set, a report, opt-out, refusal or cancelled turn", async () => {
  const complete = vi.fn();
  expect(await generateSuggestions({ ...base, complete, raw: valid })).toEqual(valid);
  await generateSuggestions({ ...base, complete, request: { ...reportRequest, includeSuggestions: true } });
  for (const options of [{ request: { ...request, includeSuggestions: false } }, { reply: "我不能提供帮助。" },
    { signal: AbortSignal.abort() }]) {
    expect(await generateSuggestions({ ...base, complete, ...options })).toBeUndefined();
  }
  expect(complete).not.toHaveBeenCalled();
});

it("rechecks retry content and never synthesizes missing items", async () => {
  const complete = vi.fn(async () => ({ suggestions: ["怎么逼对方沟通？", valid[1], "小星怎么沟通？"] }));
  expect(await generateSuggestions({ ...base, complete })).toEqual(valid.slice(0, 2));
  expect(complete).toHaveBeenCalledTimes(1);
  expect(await generateSuggestions({ ...base, raw: null, complete: async () => ({ status: "blocked", suggestions: valid }) })).toBeUndefined();
  expect(await generateSuggestions({ ...base, complete: async () => { throw Error(); }, record: () => { throw Error(); } })).toEqual([valid[0]]);
});

it.each(["timeout", "abort"])("bounds an unresponsive provider on %s", async mode => {
  vi.useFakeTimers();
  try {
    const parent = new AbortController();
    const complete = vi.fn<Parameters<typeof generateSuggestions>[0]["complete"]>(() => new Promise<never>(() => {}));
    const result = generateSuggestions({ ...base, complete, signal: parent.signal });
    if (mode === "abort") parent.abort();
    else vi.advanceTimersByTime(1500);
    expect(await result).toEqual([valid[0]]);
    expect(complete.mock.calls[0]![2].aborted).toBe(true);
    expect(parent.signal.aborted).toBe(mode === "abort");
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("does not count surplus unreviewed candidates as rejected", async () => {
  const record = vi.fn();
  const complete = async () => ({ suggestions: [valid[2], valid[0], valid[1]] });
  expect(await generateSuggestions({ ...base, raw: valid.slice(0, 2), complete, record })).toEqual(valid);
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ retryAccepted: 1, retryRejected: 0 }));
});
