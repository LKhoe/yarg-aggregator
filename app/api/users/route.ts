import { z } from "zod";
import { route } from "@/lib/api/route";
import { lenientInt } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { userProfile } from "@/lib/db/schema";
import { ilike, asc, sql } from "drizzle-orm";
import { escapeLikePattern } from "@/lib/validation";

export const GET = route(
  {
    label: "GET /api/users",
    auth: "user",
    query: z.object({ q: z.string().optional(), limit: lenientInt(20, 1, 50) }),
    failure: "Failed to fetch users",
  },
  async ({ query: { q, limit } }) => {
    const where = q ? ilike(userProfile.displayName, `%${escapeLikePattern(q)}%`) : undefined;

    const users = await db
      .select({
        displayName: userProfile.displayName,
        avatarUrl: userProfile.avatarUrl,
        createdAt: userProfile.createdAt,
      })
      .from(userProfile)
      .where(where)
      .orderBy(asc(userProfile.displayName))
      .limit(limit);

    const [countResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(userProfile)
      .where(where);

    return { users, total: Number(countResult?.count ?? 0) };
  },
);
