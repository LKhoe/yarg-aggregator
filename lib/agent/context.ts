/** The real `ToolContext`: PostgreSQL through the services. */
import { count, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { genre, song, artist, album, userProfile } from "@/lib/db/schema";
import { MusicService } from "@/lib/services/music";
import { ListService } from "@/lib/services/list";
import type { ToolContext } from "./tools";

export const dbToolContext: ToolContext = {
  async searchSongs(params) {
    const result = await MusicService.search({
      ...params,
      limit: 10,
      sortOrder: "desc",
      cursor: null,
    });
    return { total: result.total, songs: result.data };
  },

  findSong: (id) => MusicService.findById(id),

  async genreNames() {
    const rows = await db.select({ name: genre.name }).from(genre);
    return rows.map((g) => g.name);
  },

  async counts() {
    const [songs, artists, albums] = await Promise.all([
      db.select({ count: count() }).from(song),
      db.select({ count: count() }).from(artist),
      db.select({ count: count() }).from(album),
    ]);
    return { songs: songs[0].count, artists: artists[0].count, albums: albums[0].count };
  },

  async publicListsOf(username) {
    const [profile] = await db
      .select({ userId: userProfile.userId })
      .from(userProfile)
      .where(eq(userProfile.displayName, username))
      .limit(1);
    if (!profile) return null;
    return ListService.getPublicLists(profile.userId);
  },
};
