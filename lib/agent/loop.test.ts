import { describe, it, expect, vi } from "vitest";
import { LLMError } from "@/lib/services/llm";
import { agentTools, type ToolContext } from "./tools";
import {
  MAX_TOOL_ROUNDS,
  describeAgentFailure,
  generateTitle,
  hasTextToolCalls,
  runAgent,
  translateError,
  type ChatFn,
  type ChatRequest,
  type ChatResponse,
} from "./loop";

const text = (content: string | null, model?: string): ChatResponse => ({
  model,
  choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }],
});
const toolCall = (name: string, args: unknown, id = "c1"): ChatResponse => ({
  choices: [
    {
      message: {
        role: "assistant",
        content: null,
        tool_calls: [{ id, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } }],
      },
      finish_reason: "tool_calls",
    },
  ],
});

/** A scripted model: each call takes the next step (a response or an error) and is recorded. */
function script(...steps: (ChatResponse | Error)[]) {
  const calls: ChatRequest[] = [];
  const chat: ChatFn = async (body) => {
    calls.push(body);
    const step = steps[calls.length - 1];
    if (!step) throw new Error("script exhausted");
    if (step instanceof Error) throw step;
    return step;
  };
  return { chat, calls };
}

const ctx: ToolContext = {
  searchSongs: vi.fn(async () => ({ total: 0, songs: [] })),
  findSong: vi.fn(async () => null),
  genreNames: vi.fn(async () => ["Rock"]),
  counts: vi.fn(async () => ({ songs: 7, artists: 3, albums: 2 })),
  publicListsOf: vi.fn(async () => null),
};
const history = [{ role: "user" as const, content: "how many songs?" }];
const run = (chat: ChatFn, locale = "en", tier: "simple" | "medium" | "hard" = "simple") =>
  runAgent({ chat, registry: agentTools, ctx }, history, locale, tier);

describe("runAgent", () => {
  it("returns a plain answer", async () => {
    const { chat, calls } = script(text("Hello", "free-model"));
    const r = await run(chat);
    expect(r).toEqual({ reply: "Hello", toolCalls: [], model: "free-model" });
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe("simple");
    expect(calls[0].tool_choice).toBe("auto");
    expect((calls[0].tools as unknown[]).length).toBe(5);
    const msgs = calls[0].messages as { role: string; content: string }[];
    expect(msgs[0].role).toBe("system");
    expect(msgs[0].content).toContain("Respond in English.");
    expect(msgs[1]).toEqual({ role: "user", content: "how many songs?" });
  });

  it("falls back to English for an unknown locale and names the locale otherwise", async () => {
    const a = script(text("x"));
    await run(a.chat, "xx");
    expect((a.calls[0].messages as { content: string }[])[0].content).toContain("(en)");
    const b = script(text("x"));
    await run(b.chat, "pt-BR");
    expect((b.calls[0].messages as { content: string }[])[0].content).toContain("Brazilian Portuguese (pt-BR)");
  });

  it("runs one tool round and feeds the result back", async () => {
    const { chat, calls } = script(toolCall("get_stats", {}), text("7 songs", "m"));
    const r = await run(chat, "en", "medium");
    expect(r.reply).toBe("7 songs");
    expect(r.model).toBe("m");
    expect(r.toolCalls).toEqual([{ name: "get_stats", args: {}, result: { songs: 7, artists: 3, albums: 2 } }]);
    expect(calls.every((c) => c.model === "medium")).toBe(true);
    const second = calls[1].messages as { role: string; content: string; tool_call_id?: string; tool_calls?: unknown }[];
    expect(second.at(-2)?.role).toBe("assistant");
    expect(second.at(-2)?.tool_calls).toBeTruthy();
    expect(second.at(-1)).toEqual({ role: "tool", tool_call_id: "c1", content: JSON.stringify({ songs: 7, artists: 3, albums: 2 }) });
  });

  it("gives the model a readable error for bad arguments, unknown tools and broken JSON", async () => {
    const { chat } = script(
      toolCall("search_songs", { sortBy: "nope" }, "a"),
      toolCall("nope", {}, "b"),
      toolCall("get_stats", "{not json", "c"),
      text("done"),
    );
    const r = await run(chat);
    expect(r.reply).toBe("done");
    expect((r.toolCalls[0].result as { error: string }).error).toMatch(/^Invalid arguments for search_songs/);
    expect(r.toolCalls[1].result).toEqual({ error: "Unknown tool: nope" });
    expect(r.toolCalls[2].args).toEqual({});
    expect(ctx.searchSongs).not.toHaveBeenCalled();
  });

  it("retries once when a tool call comes back as text", async () => {
    const { chat, calls } = script(
      text('<tool_call>{"name": "get_stats"}</tool_call>'),
      toolCall("get_stats", {}),
      text("fine"),
    );
    const r = await run(chat);
    expect(r.reply).toBe("fine");
    expect(r.malformed).toBeUndefined();
    expect(calls).toHaveLength(3);
    // the retry starts again from the base conversation, same tier
    expect((calls[1].messages as unknown[]).length).toBe(2);
    expect(calls[1].model).toBe("simple");
  });

  it("stops after one retry and returns the malformed result", async () => {
    const bad = text('{"name": "get_genres", "arguments": {}}');
    const { chat, calls } = script(bad, bad, text("never reached"));
    const r = await run(chat);
    expect(calls).toHaveLength(2);
    expect(r).toMatchObject({ reply: "", malformed: true });
  });

  it("forces a final answer without tools after the tool-round limit", async () => {
    const steps = [...Array(MAX_TOOL_ROUNDS)].map((_, i) => toolCall("get_genres", {}, `c${i}`));
    const { chat, calls } = script(...steps, text("summary", "final"));
    const r = await run(chat);
    expect(r.reply).toBe("summary");
    expect(r.model).toBe("final");
    expect(r.toolCalls).toHaveLength(MAX_TOOL_ROUNDS);
    const last = calls.at(-1)!;
    expect(last.tools).toBeUndefined();
    expect((last.messages as { content: string }[]).at(-1)?.content).toContain("Do NOT call any more tools");
  });

  it("gives a generic reply if the forced final call fails", async () => {
    const steps = [...Array(MAX_TOOL_ROUNDS)].map((_, i) => toolCall("get_genres", {}, `c${i}`));
    const { chat } = script(...steps, new Error("boom"));
    expect((await run(chat)).reply).toMatch(/unable to generate/);
  });

  it("uses a generic reply for empty content and throws on no choices", async () => {
    expect((await run(script(text(null)).chat)).reply).toMatch(/unable to generate/);
    await expect(run(script({ choices: [] }).chat)).rejects.toThrow("No choices");
  });

  it("propagates LLM errors", async () => {
    await expect(run(script(new LLMError("limit", 429)).chat)).rejects.toBeInstanceOf(LLMError);
  });
});

describe("hasTextToolCalls", () => {
  it("detects tags and JSON tool calls, ignores prose", () => {
    const names = agentTools.names;
    expect(hasTextToolCalls("<function_call>x", names)).toBe(true);
    expect(hasTextToolCalls('{"name": "get_stats"', names)).toBe(true);
    expect(hasTextToolCalls('{"name": "other"', names)).toBe(false);
    expect(hasTextToolCalls("There are 7 songs", names)).toBe(false);
    expect(hasTextToolCalls(null, names)).toBe(false);
  });
});

describe("title and error translation", () => {
  it("generateTitle trims to 50 chars on the free tier, null on failure or empty", async () => {
    const a = script(text("  " + "x".repeat(80) + "  "));
    expect(await generateTitle(a.chat, "hi", "pt-BR")).toBe("x".repeat(50));
    expect(a.calls[0]).toMatchObject({ model: "simple", max_tokens: 60 });
    expect(JSON.stringify(a.calls[0].messages)).toContain("Brazilian Portuguese");
    expect(await generateTitle(script(text("  ")).chat, "hi", "en")).toBeNull();
    expect(await generateTitle(script(new Error("x")).chat, "hi", "en")).toBeNull();
  });

  it("translateError skips English and unknown locales, falls back on failure", async () => {
    const never = script();
    expect(await translateError(never.chat, "oops", "en")).toBe("oops");
    expect(await translateError(never.chat, "oops", "xx")).toBe("oops");
    expect(never.calls).toHaveLength(0);
    expect(await translateError(script(text(" ops ")).chat, "oops", "es")).toBe("ops");
    expect(await translateError(script(new Error("x")).chat, "oops", "es")).toBe("oops");
  });

  it("describeAgentFailure: limit → 429 with the tier hint, other → 502 translated", async () => {
    const limit = await describeAgentFailure(script().chat, new LLMError("x", 429), "en");
    expect(limit.status).toBe(429);
    expect(limit.message).toMatch(/Simple \(free\) tier/);

    const other = await describeAgentFailure(script(text("falha")).chat, new Error("gateway down"), "pt-BR");
    expect(other).toEqual({ message: "falha", status: 502 });

    expect((await describeAgentFailure(script().chat, "weird", "en")).message).toBe("Unknown error");
  });
});
