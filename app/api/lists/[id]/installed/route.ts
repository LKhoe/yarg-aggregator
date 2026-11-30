import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { songList, songListItem, installationSong } from "@/lib/db/schema";
import { eq, and, inArray, or } from "drizzle-orm";

export const GET = route(
  {
    label: "GET /api/lists/[id]/installed",
    auth: "user",
    params: idParams,
    query: z.object({ installationId: z.string().optional() }),
    failure: "Failed to check installed songs",
  },
  async ({ user, params: { id: listId }, query: { installationId } }) => {
    if (!installationId) return { installedSongIds: [] };

    // Verify the list is accessible (owned by user or public)
    const listResult = await db
      .select({ id: songList.id })
      .from(songList)
      .where(and(eq(songList.id, listId), or(eq(songList.userId, user.id), eq(songList.isPublic, true))))
      .limit(1);

    if (!listResult[0]) throw new ApiError(404, "Not found");

    // Get all song IDs from the list
    const items = await db
      .select({ songId: songListItem.songId })
      .from(songListItem)
      .where(eq(songListItem.listId, listId));

    const songIds = items.map((i) => i.songId);
    if (songIds.length === 0) return { installedSongIds: [] };

    // Check which song IDs are installed in the given installation
    const installed = await db
      .select({ songId: installationSong.songId })
      .from(installationSong)
      .where(and(eq(installationSong.installationId, installationId), inArray(installationSong.songId, songIds)));

    return { installedSongIds: installed.map((i) => i.songId) };
  },
);
