import { z } from "zod";
import { route } from "@/lib/api/route";
import { normalizeSearchTerm } from "@/lib/explore";
import { ExploreService } from "@/lib/services/explore";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";

export const GET = route(
  {
    label: "GET /api/explore/artists",
    // Public typeahead: same per-IP limit as the music search it runs beside (the UI debounces).
    auth: "public",
    rateLimit: RATE_LIMIT_POLICIES.musicSearch,
    query: z.object({ q: z.string().optional() }),
    failure: "Failed to search artists",
  },
  async ({ query }) => {
    const term = normalizeSearchTerm(query.q);
    return { artists: term ? await ExploreService.searchArtists(term) : [] };
  },
);
