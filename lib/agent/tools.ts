/**
 * Tool registry of the admin agent: each tool is defined once (name, description, zod schema of its
 * arguments, executor). The list sent to the model and the validation of what it sends back both come
 * from that one definition. No database import here: executors talk to a `ToolContext`
 * (`lib/agent/context.ts` has the real one), so tests pass a fake.
 */
import { z } from "zod";
import { PROVIDER_SOURCES } from "@/types";

export const INSTRUMENTS = ["guitar", "bass", "drums", "keys", "vocals"] as const;
export const SORT_FIELDS = ["relevance", "name", "artist", "album", "createdAt"] as const;

export type SongSearch = {
  query: string;
  genre: string;
  instruments: string[];
  source: "" | (typeof PROVIDER_SOURCES)[number];
  sortBy: (typeof SORT_FIELDS)[number];
};

/** The fields of a search hit the agent shows the model (`ProviderMusic` satisfies it). */
export type SongSummary = {
  id?: string;
  name?: string;
  artist?: string | null;
  album?: string | null;
  genre?: string | null;
  year?: number | null;
  charter?: string | null;
  instruments?: unknown;
};

/** What the tools need from the outside world. */
export interface ToolContext {
  /** At most 10 songs. */
  searchSongs(params: SongSearch): Promise<{ total: number; songs: SongSummary[] }>;
  findSong(id: string): Promise<unknown>;
  genreNames(): Promise<string[]>;
  counts(): Promise<{ songs: number; artists: number; albums: number }>;
  /** `null` when no user has that display name. */
  publicListsOf(username: string): Promise<unknown | null>;
}

export type Tool<S extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  schema: S;
  run(args: z.output<S>, ctx: ToolContext): Promise<unknown>;
};

function defineTool<S extends z.ZodType>(tool: Tool<S>): Tool<S> {
  return tool;
}

const searchSongs = defineTool({
  name: "search_songs",
  description:
    "Search for songs in the database. Returns up to 10 matching songs with title, artist, genre, instruments, and difficulty.",
  schema: z.object({
    query: z.string().optional().describe("Search query (song title, artist, charter, etc.)"),
    genre: z.string().optional().describe("Filter by genre name (exact match)"),
    instruments: z
      .array(z.enum(INSTRUMENTS))
      .optional()
      .describe("Filter to songs that have these instruments charted"),
    source: z.enum(["", ...PROVIDER_SOURCES]).optional().describe("Filter by data source"),
    sortBy: z.enum(SORT_FIELDS).optional().describe("Sort field (default: relevance)"),
  }),
  async run(args, ctx) {
    const result = await ctx.searchSongs({
      query: args.query ?? "",
      genre: args.genre ?? "",
      instruments: args.instruments ?? [],
      source: args.source ?? "",
      sortBy: args.sortBy ?? "relevance",
    });
    return {
      total: result.total,
      returned: result.songs.length,
      songs: result.songs.map((s) => ({
        id: s.id,
        name: s.name,
        artist: s.artist,
        album: s.album,
        genre: s.genre,
        year: s.year,
        charter: s.charter,
        instruments: s.instruments,
      })),
    };
  },
});

const getSongDetails = defineTool({
  name: "get_song_details",
  description:
    "Get detailed information about a specific song by its ID, including all difficulty levels and download URLs.",
  schema: z.object({ id: z.string().min(1).describe("Song UUID") }),
  run: (args, ctx) => ctx.findSong(args.id),
});

const getGenres = defineTool({
  name: "get_genres",
  description: "Get all available genre names in the database.",
  schema: z.object({}),
  async run(_args, ctx) {
    return { genres: [...(await ctx.genreNames())].sort() };
  },
});

const getStats = defineTool({
  name: "get_stats",
  description: "Get platform statistics: total number of songs, artists, and albums.",
  schema: z.object({}),
  run: (_args, ctx) => ctx.counts(),
});

const getUserLists = defineTool({
  name: "get_user_lists",
  description: "Get public song lists/playlists for a user by display name.",
  schema: z.object({ username: z.string().min(1).describe("User's display name") }),
  async run(args, ctx) {
    const lists = await ctx.publicListsOf(args.username);
    return lists === null ? { error: "User not found" } : { lists };
  },
});

export const AGENT_TOOLS: readonly Tool[] = [searchSongs, getSongDetails, getGenres, getStats, getUserLists] as Tool[];

export type ToolOutcome = { ok: true; result: unknown } | { ok: false; result: { error: string } };

export type ToolSpec = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export class ToolRegistry {
  private readonly byName: Map<string, Tool>;

  constructor(readonly tools: readonly Tool[] = AGENT_TOOLS) {
    this.byName = new Map(tools.map((t) => [t.name, t]));
  }

  get names(): string[] {
    return this.tools.map((t) => t.name);
  }

  /** The tool list for the model, derived from the zod schemas. */
  specs(): ToolSpec[] {
    return this.tools.map((t) => {
      const parameters = z.toJSONSchema(t.schema, { io: "input" }) as Record<string, unknown>;
      delete parameters.$schema;
      return { type: "function", function: { name: t.name, description: t.description, parameters } };
    });
  }

  /**
   * Validates what the model sent and runs the tool. Never throws for bad input: an unknown tool or
   * invalid arguments come back as `{ ok: false, result: { error } }`, which is fed to the model.
   * Executor failures (database down) do throw: the caller decides.
   */
  async execute(name: string, rawArgs: unknown, ctx: ToolContext): Promise<ToolOutcome> {
    const tool = this.byName.get(name);
    if (!tool) return { ok: false, result: { error: `Unknown tool: ${name}` } };

    // Models often send null for an argument they leave out
    const cleaned =
      rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
        ? Object.fromEntries(Object.entries(rawArgs).filter(([, v]) => v !== null))
        : {};
    const parsed = tool.schema.safeParse(cleaned);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`)
        .join("; ");
      return { ok: false, result: { error: `Invalid arguments for ${name}: ${detail}` } };
    }
    return { ok: true, result: await tool.run(parsed.data, ctx) };
  }
}

export const agentTools = new ToolRegistry();
