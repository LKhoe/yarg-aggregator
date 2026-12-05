import type { InstalledSongRecord } from "./deserializer";
import { artistKeyPart, titleKey } from "@/services/songs/normalize";

// =============================================================================
// Installed songs that share a title but not an artist (covers, wrong artist
// tags, songs that happen to have the same name). Only listed for review: unlike
// duplicates there is no "best" one to keep.
// =============================================================================

export interface SameTitleArtist {
  /** Artist as the first song with this artist key spells it */
  artist: string;
  songs: { song: InstalledSongRecord; index: number }[];
}

export interface SameTitleGroup {
  /** Title as the first song of the group spells it */
  title: string;
  /** At least two, in cache order */
  artists: SameTitleArtist[];
}

/**
 * Groups songs by `titleKey` (so "Song (Live)" and "Song" match) and keeps the groups
 * with two or more artists by `artistKeyPart` (so "AC/DC" and "ACDC" are one artist).
 * Songs without a title are left out. Groups are sorted by title.
 */
export function findSameTitleGroups(
  songs: InstalledSongRecord[],
): SameTitleGroup[] {
  const byTitle = new Map<
    string,
    { title: string; artists: Map<string, SameTitleArtist> }
  >();

  songs.forEach((song, index) => {
    if (!song.title.trim()) return;
    const tKey = titleKey(song.title);
    let group = byTitle.get(tKey);
    if (!group) {
      group = { title: song.title, artists: new Map() };
      byTitle.set(tKey, group);
    }
    const aKey = artistKeyPart(song.artist);
    let artist = group.artists.get(aKey);
    if (!artist) {
      artist = { artist: song.artist, songs: [] };
      group.artists.set(aKey, artist);
    }
    artist.songs.push({ song, index });
  });

  return [...byTitle.values()]
    .filter((g) => g.artists.size > 1)
    .map((g) => ({ title: g.title, artists: [...g.artists.values()] }))
    .sort((a, b) => a.title.localeCompare(b.title));
}
