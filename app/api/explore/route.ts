import { route } from "@/lib/api/route";
import { ExploreService } from "@/lib/services/explore";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";

export const GET = route(
  {
    label: "GET /api/explore",
    // Public, read-only and served from a Redis cache that writers invalidate; same per-IP limit as search.
    auth: "public",
    rateLimit: RATE_LIMIT_POLICIES.musicSearch,
    failure: "Failed to load explore shelves",
  },
  async () => ExploreService.getShelves(),
);
