import { z } from "zod";
import { route } from "@/lib/api/route";
import { lenientInt } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { genre } from "@/lib/db/schema";
import { ilike, asc } from "drizzle-orm";
import { escapeLikePattern } from "@/lib/validation";
import { isListId } from "@/lib/explore";
import { ListService } from "@/lib/services/list";

export const GET = route(
  {
    label: "GET /api/genres",
    // The session is optional: it lets the owner see the genres of their own private list.
    auth: "optional",
    query: z.object({
      all: z.string().optional(),
      q: z.string().optional(),
      list: z.string().optional().transform((v) => (isListId(v) ? v : undefined)),
      limit: lenientInt(20, 1, 100),
      cursor: lenientInt(0, 0),
    }),
    failure: "Failed to fetch genres",
  },
  async ({ user, query }) => {
    const { q, limit, cursor } = query;

    // Only the genres of the songs in one list (a private list of someone else has none).
    if (query.list) {
      const names = await ListService.getListGenres(query.list, user?.id ?? null);
      return { genres: names.map((name) => ({ id: name, name })), hasMore: false, nextCursor: null };
    }
    const genreQuery = db
      .select({ id: genre.id, name: genre.name })
      .from(genre)
      .where(q ? ilike(genre.name, `%${escapeLikePattern(q)}%`) : undefined);

    if (query.all === "true") {
      const genres = await genreQuery.orderBy(asc(genre.name));
      return { genres, hasMore: false, nextCursor: null };
    }

    const genres = await genreQuery
      .orderBy(asc(genre.name))
      .limit(limit + 1)
      .offset(cursor);

    const hasMore = genres.length > limit;
    return {
      genres: hasMore ? genres.slice(0, limit) : genres,
      hasMore,
      nextCursor: hasMore ? cursor + limit : null,
    };
  },
);
