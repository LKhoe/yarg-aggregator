import { z } from "zod";
import { route } from "@/lib/api/route";
import { ListService } from "@/lib/services/list";

export const GET = route(
  {
    label: "GET /api/lists/search",
    auth: "user",
    query: z.object({ q: z.string().optional() }),
    failure: "Failed to search lists",
  },
  async ({ user, query: { q } }) => {
    const query = q ?? "";
    if (query.length < 2) return [];
    return ListService.searchPublicLists(query, user.id);
  },
);
