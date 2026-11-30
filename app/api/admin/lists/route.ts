import { route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { songList, songListItem, userProfile } from "@/lib/db/schema";
import { eq, count, desc } from "drizzle-orm";

export const GET = route(
  { label: "GET /api/admin/lists", auth: { role: "admin" }, failure: "Failed to fetch lists" },
  async () => {
    const lists = await db
      .select({
        id: songList.id,
        name: songList.name,
        slug: songList.slug,
        isFavorites: songList.isFavorites,
        isPublic: songList.isPublic,
        createdAt: songList.createdAt,
        ownerDisplayName: userProfile.displayName,
        itemCount: count(songListItem.id),
      })
      .from(songList)
      .innerJoin(userProfile, eq(songList.userId, userProfile.userId))
      .leftJoin(songListItem, eq(songList.id, songListItem.listId))
      .groupBy(songList.id, userProfile.displayName)
      .orderBy(desc(songList.createdAt));

    return { lists };
  },
);
