import { db } from "@/lib/db";
import { userProfile, songList, songListItem, song } from "@/lib/db/schema";
import { and, count, desc, eq, isNotNull } from "drizzle-orm";
import type { PublicListMeta, PublicProfileMeta } from "@/lib/public-metadata";

/**
 * Minimal reads for link previews. They return only what the public pages already
 * show (app/api/users/[username]/route.ts and .../lists/route.ts): the profile by
 * display name, and *public* lists only. Callers must validate params first.
 */

export async function getPublicProfileMeta(username: string): Promise<PublicProfileMeta | null> {
  const [profile] = await db
    .select({
      userId: userProfile.userId,
      displayName: userProfile.displayName,
      avatarUrl: userProfile.avatarUrl,
    })
    .from(userProfile)
    .where(eq(userProfile.displayName, username))
    .limit(1);
  if (!profile) return null;

  const [row] = await db
    .select({ n: count() })
    .from(songList)
    .where(and(eq(songList.userId, profile.userId), eq(songList.isPublic, true)));

  return {
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    publicListCount: Number(row?.n ?? 0),
  };
}

export async function getPublicListMeta(username: string, slug: string): Promise<PublicListMeta | null> {
  const [owner] = await db
    .select({
      userId: userProfile.userId,
      displayName: userProfile.displayName,
      avatarUrl: userProfile.avatarUrl,
    })
    .from(userProfile)
    .where(eq(userProfile.displayName, username))
    .limit(1);
  if (!owner) return null;

  const [list] = await db
    .select({ id: songList.id, name: songList.name })
    .from(songList)
    .where(and(eq(songList.userId, owner.userId), eq(songList.slug, slug), eq(songList.isPublic, true)))
    .limit(1);
  if (!list) return null;

  const [total] = await db
    .select({ n: count() })
    .from(songListItem)
    .where(eq(songListItem.listId, list.id));

  const [cover] = await db
    .select({ url: song.albumImageUrl })
    .from(songListItem)
    .innerJoin(song, eq(song.id, songListItem.songId))
    .where(and(eq(songListItem.listId, list.id), isNotNull(song.albumImageUrl)))
    .orderBy(desc(songListItem.addedAt))
    .limit(1);

  return {
    name: list.name,
    ownerDisplayName: owner.displayName,
    songCount: Number(total?.n ?? 0),
    coverUrl: cover?.url ?? null,
    ownerAvatarUrl: owner.avatarUrl,
  };
}
