import { z } from "zod";
import { route } from "@/lib/api/route";
import { lenientInt } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { genre } from "@/lib/db/schema";
import { ilike, asc } from "drizzle-orm";
import { escapeLikePattern } from "@/lib/validation";

export const GET = route(
  {
    label: "GET /api/genres",
    auth: "public",
    query: z.object({
      all: z.string().optional(),
      q: z.string().optional(),
      limit: lenientInt(20, 1, 100),
      cursor: lenientInt(0, 0),
    }),
    failure: "Failed to fetch genres",
  },
  async ({ query }) => {
    const { q, limit, cursor } = query;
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
