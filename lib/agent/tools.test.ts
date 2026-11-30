import { describe, it, expect, vi } from "vitest";
import { PROVIDER_SOURCES } from "@/types";
import { AGENT_TOOLS, ToolRegistry, agentTools, type ToolContext } from "./tools";

function fakeCtx(over: Partial<ToolContext> = {}): ToolContext {
  return {
    searchSongs: vi.fn(async () => ({
      total: 42,
      songs: [
        { id: "s1", name: "Song", artist: "A", album: "B", genre: "Rock", year: 1999, charter: "c", instruments: ["guitar"] },
      ],
    })),
    findSong: vi.fn(async (id: string) => ({ id })),
    genreNames: vi.fn(async () => ["Rock", "Jazz"]),
    counts: vi.fn(async () => ({ songs: 1, artists: 2, albums: 3 })),
    publicListsOf: vi.fn(async (u: string) => (u === "ann" ? [{ id: "l1" }] : null)),
    ...over,
  };
}

describe("registry specs", () => {
  const specs = agentTools.specs();

  it("lists every tool once, with the names the prompt relies on", () => {
    expect(specs.map((s) => s.function.name)).toEqual([
      "search_songs",
      "get_song_details",
      "get_genres",
      "get_stats",
      "get_user_lists",
    ]);
    expect(new Set(specs.map((s) => s.function.name)).size).toBe(AGENT_TOOLS.length);
  });

  it("derives the JSON schema from the zod schema", () => {
    const search = specs[0].function.parameters as {
      type: string;
      properties: Record<string, { enum?: string[]; items?: { enum: string[] }; type?: string }>;
      required?: string[];
    };
    expect(search.type).toBe("object");
    expect(search).not.toHaveProperty("$schema");
    expect(search.properties.source.enum).toEqual(["", ...PROVIDER_SOURCES]);
    expect(search.properties.instruments.items?.enum).toEqual(["guitar", "bass", "drums", "keys", "vocals"]);
    expect(search.properties.sortBy.enum).toEqual(["relevance", "name", "artist", "album", "createdAt"]);
    expect(search.required ?? []).toEqual([]);

    const details = specs[1].function.parameters as { required: string[] };
    expect(details.required).toEqual(["id"]);
  });
});

describe("execute", () => {
  it("runs search_songs with defaults and summarises the songs", async () => {
    const ctx = fakeCtx();
    const out = await agentTools.execute("search_songs", {}, ctx);
    expect(ctx.searchSongs).toHaveBeenCalledWith({ query: "", genre: "", instruments: [], source: "", sortBy: "relevance" });
    expect(out).toEqual({
      ok: true,
      result: {
        total: 42,
        returned: 1,
        songs: [
          { id: "s1", name: "Song", artist: "A", album: "B", genre: "Rock", year: 1999, charter: "c", instruments: ["guitar"] },
        ],
      },
    });
  });

  it("passes valid filters through and ignores null and unknown arguments", async () => {
    const ctx = fakeCtx();
    await agentTools.execute(
      "search_songs",
      { query: "queen", genre: null, instruments: ["drums"], source: "enchor", sortBy: "name", bogus: 1 },
      ctx,
    );
    expect(ctx.searchSongs).toHaveBeenCalledWith({
      query: "queen",
      genre: "",
      instruments: ["drums"],
      source: "enchor",
      sortBy: "name",
    });
  });

  it("returns a tool error, not a throw, for invalid arguments", async () => {
    const ctx = fakeCtx();
    const bad = await agentTools.execute("search_songs", { sortBy: "popularity", source: "spotify" }, ctx);
    expect(bad.ok).toBe(false);
    const error = (bad.result as { error: string }).error;
    expect(error).toMatch(/^Invalid arguments for search_songs: /);
    expect(error).toContain("sortBy");
    expect(ctx.searchSongs).not.toHaveBeenCalled();

    const missing = await agentTools.execute("get_song_details", {}, ctx);
    expect(missing).toMatchObject({ ok: false });
    expect(ctx.findSong).not.toHaveBeenCalled();
  });

  it("treats non-object arguments as empty", async () => {
    const out = await agentTools.execute("get_stats", "oops", fakeCtx());
    expect(out.ok).toBe(true);
  });

  it("returns a tool error for an unknown tool", async () => {
    expect(await agentTools.execute("drop_tables", {}, fakeCtx())).toEqual({
      ok: false,
      result: { error: "Unknown tool: drop_tables" },
    });
  });

  it("get_song_details, get_genres, get_stats", async () => {
    const ctx = fakeCtx();
    expect(await agentTools.execute("get_song_details", { id: "x" }, ctx)).toEqual({ ok: true, result: { id: "x" } });
    expect(await agentTools.execute("get_genres", {}, ctx)).toEqual({ ok: true, result: { genres: ["Jazz", "Rock"] } });
    expect(await agentTools.execute("get_stats", {}, ctx)).toEqual({
      ok: true,
      result: { songs: 1, artists: 2, albums: 3 },
    });
  });

  it("get_user_lists reports an unknown user to the model", async () => {
    const ctx = fakeCtx();
    expect(await agentTools.execute("get_user_lists", { username: "ann" }, ctx)).toEqual({
      ok: true,
      result: { lists: [{ id: "l1" }] },
    });
    expect(await agentTools.execute("get_user_lists", { username: "nobody" }, ctx)).toEqual({
      ok: true,
      result: { error: "User not found" },
    });
  });

  it("lets executor failures propagate", async () => {
    const ctx = fakeCtx({ counts: vi.fn().mockRejectedValue(new Error("db down")) });
    await expect(new ToolRegistry().execute("get_stats", {}, ctx)).rejects.toThrow("db down");
  });
});
