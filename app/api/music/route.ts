import { z } from "zod";
import { route } from "@/lib/api/route";
import { lenientInt } from "@/lib/api/schemas";
import { MusicService } from "@/lib/services/music";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { isProviderSource, type SearchParams } from "@/types";
import { isListId, parseDecade } from "@/lib/explore";

const MAX_QUERY_LENGTH = 100;
const MAX_BATCH_IDS = 100;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SORT_BY = ["name", "artist", "album", "createdAt", "relevance"] as const;
const INSTRUMENTS = ["guitar", "bass", "drums", "keys", "vocals", "harmony"];

export const POST = route(
  {
    label: "POST /api/music",
    auth: "public",
    rateLimit: RATE_LIMIT_POLICIES.musicBatch,
    body: z.object({
      musicIds: z.array(z.string({ error: "All musicIds must be strings" }), { error: "musicIds must be an array" }),
    }),
    failure: "Failed to fetch music data",
  },
  async ({ body: { musicIds } }) => {
    if (musicIds.length === 0) return [];

    const validIds = musicIds.filter((id) => UUID_REGEX.test(id));

    // Limit the number of IDs to prevent excessive database queries
    const limitedIds = validIds.slice(0, MAX_BATCH_IDS);
    if (validIds.length > MAX_BATCH_IDS) {
      console.warn(`Batch request limited to ${MAX_BATCH_IDS} items (requested ${validIds.length})`);
    }

    // Find all music documents by their IDs in a single query
    return MusicService.findByIds(limitedIds);
  },
);

// Unknown values fall back to the default instead of failing the request.
const searchQuery = z.object({
  query: z.string().optional(),
  limit: lenientInt(20, 1, 100),
  sortBy: z
    .string()
    .optional()
    .transform((v): NonNullable<SearchParams["sortBy"]> =>
      SORT_BY.includes(v as (typeof SORT_BY)[number]) ? (v as (typeof SORT_BY)[number]) : "createdAt",
    ),
  sortOrder: z.string().optional().transform((v) => (v === "asc" ? "asc" : "desc")),
  source: z
    .string()
    .optional()
    .transform((v): SearchParams["source"] => (isProviderSource(v) ? v : "")),
  instruments: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").filter((i) => INSTRUMENTS.includes(i)) : [])),
  genre: z.string().optional(),
  cursor: z.string().optional(),
  installationId: z.string().optional(),
  installed: z.string().optional(),
  artist: z.string().optional(),
  album: z.string().optional(),
  charter: z.string().optional(),
  decade: z.string().optional().transform((v) => parseDecade(v) ?? undefined),
  list: z.string().optional().transform((v) => (isListId(v) ? v : undefined)),
  origin: z.string().optional().transform((v) => (v === "br" ? v : undefined)),
});

export const GET = route(
  {
    label: "GET /api/music",
    // Public endpoint: per-IP limit (the UI debounces typing at 300ms, so 120/min is generous).
    // The session is optional: signed-in users also get their own flags in the results.
    auth: "optional",
    rateLimit: RATE_LIMIT_POLICIES.musicSearch,
    query: searchQuery,
    failure: "Failed to fetch music",
  },
  async ({ user, query: q }) => {
    const params: SearchParams = {
      // Capped: the trigram match cost grows with the length of the input
      query: (q.query || "").slice(0, MAX_QUERY_LENGTH),
      limit: q.limit,
      sortBy: q.sortBy,
      sortOrder: q.sortOrder,
      genre: q.genre || "",
      instruments: q.instruments,
      source: q.source,
      cursor: q.cursor ?? null,
      installationId: q.installationId || null,
      installed: q.installed === "true",
      artist: q.artist || undefined,
      album: q.album || undefined,
      charter: q.charter || undefined,
      decade: q.decade,
      listId: q.list,
      origin: q.origin,
    };

    return MusicService.search(params, user?.id);
  },
);
