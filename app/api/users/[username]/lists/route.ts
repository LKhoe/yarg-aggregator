import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { db } from "@/lib/db";
import { userProfile } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { ListService } from "@/lib/services/list";

export const GET = route(
  {
    label: "GET /api/users/[username]/lists",
    auth: "public", // public profile
    params: z.object({ username: z.string() }),
    query: z.object({ slug: z.string().optional() }),
    failure: "Failed to fetch lists",
  },
  async ({ params: { username }, query: { slug } }) => {
    // Find user by display name
    const profileResult = await db.select().from(userProfile).where(eq(userProfile.displayName, username)).limit(1);
    const profile = profileResult[0];

    if (!profile) throw new ApiError(404, "User not found");

    // If slug is provided, return a single list with songs
    if (slug) {
      const list = await ListService.getListBySlug(profile.userId, slug);

      if (!list || !list.isPublic) throw new ApiError(404, "List not found");

      return {
        id: list.id,
        name: list.name,
        slug: list.slug,
        owner: {
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
        },
        songs: list.items.map((item) => ({
          id: item.song.id,
          name: item.song.title,
          artist: item.song.artist.name,
          album: item.song.album?.name ?? null,
          albumImageUrl: item.song.albumImageUrl,
          addedAt: item.addedAt,
          downloadUrls: item.song.downloadUrls,
          vocalParts: item.song.vocalParts ?? null,
          instruments: {
            guitar: item.song.diffGuitar ?? null,
            bass: item.song.diffBass ?? null,
            drums: item.song.diffDrums ?? null,
            keys: item.song.diffKeys ?? null,
            vocals: item.song.diffVocals ?? null,
          },
        })),
      };
    }

    const lists = await ListService.getPublicLists(profile.userId);

    return lists.map((list) => ({
      id: list.id,
      name: list.name,
      slug: list.slug,
      isFavorites: list.isFavorites,
      itemCount: list.itemCount,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
    }));
  },
);
