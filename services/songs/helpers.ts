import type { ProviderMusic } from "@/types";
import { db } from "@/lib/db";
import { song, artist, album, genre, downloadUrl, nameAlias } from "@/lib/db/schema";
import { and, eq, inArray, or } from "drizzle-orm";
import { randomUUID } from "crypto";
import type { Song, NewSong } from "@/lib/db/schema";
import { songKey } from "./normalize";
import { canonicalName, nameKey } from "@/services/names/name-key";

// =============================================================================
// Instrument Counting Utilities
// =============================================================================

export function getInstrumentCountFromProviderMusic(
  instruments: ProviderMusic["instruments"],
): number {
  let count = 0;
  if (instruments.guitar !== undefined && instruments.guitar !== null) count++;
  if (instruments.bass !== undefined && instruments.bass !== null) count++;
  if (instruments.drums !== undefined && instruments.drums !== null) count++;
  if (instruments.keys !== undefined && instruments.keys !== null) count++;
  if (instruments.vocals !== undefined && instruments.vocals !== null) count++;
  return count;
}

export function getInstrumentCountFromDBSong(song: {
  diffGuitar: number | null;
  diffBass: number | null;
  diffDrums: number | null;
  diffKeys: number | null;
  diffVocals: number | null;
}): number {
  let count = 0;
  if (song.diffGuitar !== null) count++;
  if (song.diffBass !== null) count++;
  if (song.diffDrums !== null) count++;
  if (song.diffKeys !== null) count++;
  if (song.diffVocals !== null) count++;
  return count;
}

export function getMetadataCount(song: ProviderMusic): number {
  let count = 0;
  if (song.album) count++;
  if (song.genre) count++;
  if (song.year) count++;
  return count;
}

// =============================================================================
// Songs with Keys Type
// =============================================================================

export type SongWithKey = ProviderMusic & { key: string };

// =============================================================================
// Step 1: Normalize Songs & Add Keys
// =============================================================================

/**
 * Adds the song key. `artistAliases` (alias key → target name, from `fetchArtistAliases`) makes a
 * merged spelling ("Mot�rhead") key like its target, matching the keys the boot-time re-key stores.
 */
export function normalizeProviderSongs(
  songs: ProviderMusic[],
  artistAliases: Map<string, string> = new Map(),
): SongWithKey[] {
  return songs.map((s) => ({
    ...s,
    key: songKey(s.name, artistAliases.get(nameKey(s.artist)) ?? s.artist),
  }));
}

/** Artist aliases (alias key → target name) for these songs' artists. */
export async function fetchArtistAliases(songs: ProviderMusic[]): Promise<Map<string, string>> {
  const keys = [...new Set(songs.map((s) => nameKey(s.artist)))];
  if (keys.length === 0) return new Map();
  const rows = await db
    .select({ aliasKey: nameAlias.aliasKey, targetName: nameAlias.targetName })
    .from(nameAlias)
    .where(and(eq(nameAlias.kind, "artist"), inArray(nameAlias.aliasKey, keys)));
  return new Map(rows.map((r) => [r.aliasKey, r.targetName]));
}

// =============================================================================
// Step 2: Deduplicate Songs (keep best version by instrument count, then metadata)
// =============================================================================

export function deduplicateSongs(songsWithKeys: SongWithKey[]): SongWithKey[] {
  const uniqueMap = new Map<string, SongWithKey>();

  for (const s of songsWithKeys) {
    const existing = uniqueMap.get(s.key);
    if (!existing) {
      uniqueMap.set(s.key, s);
    } else {
      // Priority 1: More instruments wins
      const newInstruments = getInstrumentCountFromProviderMusic(s.instruments);
      const existingInstruments = getInstrumentCountFromProviderMusic(
        existing.instruments,
      );
      if (newInstruments > existingInstruments) {
        uniqueMap.set(s.key, s);
      } else if (
        newInstruments === existingInstruments &&
        getMetadataCount(s) > getMetadataCount(existing)
      ) {
        // Priority 2: More metadata wins (when instruments are equal)
        uniqueMap.set(s.key, s);
      }
    }
  }

  return Array.from(uniqueMap.values());
}

// =============================================================================
// Step 3: Fetch Existing Songs by Keys
// =============================================================================

export interface ExistingSongWithDownloads extends Song {
  downloads: { id: string; url: string; source: string; songId: string }[];
}

export async function fetchExistingSongs(
  keys: string[],
): Promise<Map<string, ExistingSongWithDownloads>> {
  if (keys.length === 0) return new Map();

  const existingSongs = await db
    .select()
    .from(song)
    .where(inArray(song.key, keys))
    .leftJoin(downloadUrl, eq(song.id, downloadUrl.songId));

  // Group by song and collect downloads
  const existingMap = new Map<string, ExistingSongWithDownloads>();
  existingSongs.forEach((row) => {
    if (!existingMap.has(row.song.key)) {
      existingMap.set(row.song.key, {
        ...row.song,
        downloads: [],
      });
    }
    if (row.download_url) {
      existingMap.get(row.song.key)!.downloads.push(row.download_url);
    }
  });

  return existingMap;
}

// =============================================================================
// Step 4: Resolve Metadata (Artists, Albums, Genres) in Bulk
// =============================================================================

export interface MetadataMaps {
  /** Raw provider name → row id. */
  artistMap: Map<string, string>;
  albumMap: Map<string, string>;
  genreMap: Map<string, string>;
}

type NameTableRef = typeof artist | typeof album | typeof genre;

/**
 * Finds or creates the rows for these raw names by `nameKey` (so "MERCYME" lands on "MercyMe"),
 * following manual/lossy aliases. New rows store the canonical spelling; existing rows keep theirs.
 */
async function upsertNames(
  table: NameTableRef,
  kind: "artist" | "album" | "genre",
  rawNames: string[],
): Promise<Map<string, string>> {
  if (rawNames.length === 0) return new Map();

  const ownKeys = new Map(rawNames.map((raw) => [raw, nameKey(raw)]));
  const aliasRows = await db
    .select()
    .from(nameAlias)
    .where(and(eq(nameAlias.kind, kind), inArray(nameAlias.aliasKey, [...new Set(ownKeys.values())])));
  const aliases = new Map(aliasRows.map((a) => [a.aliasKey, a]));

  const keyOf = new Map<string, string>();
  const toInsert = new Map<string, string>(); // key → spelling for a new row
  for (const raw of rawNames) {
    const own = ownKeys.get(raw)!;
    const alias = aliases.get(own);
    const key = alias?.targetKey ?? own;
    keyOf.set(raw, key);
    if (!toInsert.has(key)) toInsert.set(key, alias?.targetName ?? canonicalName(raw));
  }

  // DO NOTHING on any unique conflict (name_key, or a name kept by an older row), then read back.
  await db
    .insert(table)
    .values([...toInsert].map(([key, name]) => ({ id: randomUUID(), name, nameKey: key })))
    .onConflictDoNothing();
  const rows = await db
    .select({ id: table.id, name: table.name, nameKey: table.nameKey })
    .from(table)
    .where(or(inArray(table.nameKey, [...toInsert.keys()]), inArray(table.name, [...toInsert.values()])));
  const byKey = new Map(rows.filter((r) => r.nameKey).map((r) => [r.nameKey!, r.id]));
  const byName = new Map(rows.map((r) => [r.name, r.id]));

  const result = new Map<string, string>();
  for (const raw of rawNames) {
    const key = keyOf.get(raw)!;
    const id = byKey.get(key) ?? byName.get(toInsert.get(key)!);
    if (id) result.set(raw, id);
  }
  return result;
}

/**
 * Resolves artist/album/genre ids for the songs about to be written: every name of a new song, and
 * for an existing song only the album/genre it lacks (so ignored songs create no orphan rows).
 */
export async function resolveMetadata(
  songs: SongWithKey[],
  existing: Map<string, Pick<Song, "albumId" | "genreId">> = new Map(),
): Promise<MetadataMaps> {
  const artists = new Set<string>();
  const albums = new Set<string>();
  const genres = new Set<string>();
  for (const s of songs) {
    const current = existing.get(s.key);
    if (!current) artists.add(s.artist);
    if (s.album && !current?.albumId) albums.add(s.album);
    if (s.genre && !current?.genreId) genres.add(s.genre);
  }

  const [artistMap, albumMap, genreMap] = await Promise.all([
    upsertNames(artist, "artist", [...artists]),
    upsertNames(album, "album", [...albums]),
    upsertNames(genre, "genre", [...genres]),
  ]);
  return { artistMap, albumMap, genreMap };
}

// =============================================================================
// Step 5: Insert New Songs
// =============================================================================

export interface InsertedSong {
  id: string;
  key: string;
}

export async function insertNewSongs(
  songs: SongWithKey[],
  metadata: MetadataMaps,
  provider: string,
): Promise<InsertedSong[]> {
  if (songs.length === 0) return [];

  const newSongData = songs.map((songData) => {
    const artistId = metadata.artistMap.get(songData.artist)!;
    const albumId = songData.album
      ? (metadata.albumMap.get(songData.album) ?? null)
      : null;
    const genreId = songData.genre
      ? (metadata.genreMap.get(songData.genre) ?? null)
      : null;

    const diffs = {
      diffGuitar: songData.instruments.guitar ?? null,
      diffBass: songData.instruments.bass ?? null,
      diffDrums: songData.instruments.drums ?? null,
      diffKeys: songData.instruments.keys ?? null,
      diffVocals: songData.instruments.vocals ?? null,
    };

    return {
      id: randomUUID(),
      key: songData.key,
      title: songData.name,
      year: songData.year,
      artistId,
      albumId,
      genreId,
      charter: songData.charter,
      previewUrl: null,
      albumImageUrl: songData.coverUrl,
      vocalParts: songData.vocalParts ?? null,
      ...diffs,
      ...(songData.sourceUpdatedAt
        ? { createdAt: songData.sourceUpdatedAt }
        : {}),
    };
  });

  // Insert songs and their downloads in a transaction
  const insertedSongs = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(song)
      .values(newSongData)
      .returning({ id: song.id, key: song.key });

    // Insert downloads for each song
    const downloadInserts = inserted.map((insertedSong, index) => {
      const originalSong = songs[index];
      const firstDownload = originalSong.downloadUrls?.[0];
      if (!firstDownload) return Promise.resolve();
      return tx.insert(downloadUrl).values({
        id: randomUUID(),
        url: firstDownload.url,
        source: provider,
        songId: insertedSong.id,
      });
    });

    await Promise.all(downloadInserts);
    return inserted;
  });

  return insertedSongs;
}

// =============================================================================
// Step 6: Update Existing Songs
// =============================================================================

export interface UpdateResult {
  updated: number;
  ignored: number;
  songIds: string[];
}

export async function updateExistingSongs(
  songsToUpdate: { song: SongWithKey; existing: ExistingSongWithDownloads }[],
  metadata: MetadataMaps,
  provider: string,
): Promise<UpdateResult> {
  const result: UpdateResult = { updated: 0, ignored: 0, songIds: [] };
  const transactionOps: Promise<unknown>[] = [];

  for (const { song: songData, existing } of songsToUpdate) {
    const albumId = songData.album
      ? (metadata.albumMap.get(songData.album) ?? null)
      : null;
    const genreId = songData.genre
      ? (metadata.genreMap.get(songData.genre) ?? null)
      : null;

    const diffs = {
      diffGuitar: songData.instruments.guitar ?? null,
      diffBass: songData.instruments.bass ?? null,
      diffDrums: songData.instruments.drums ?? null,
      diffKeys: songData.instruments.keys ?? null,
      diffVocals: songData.instruments.vocals ?? null,
    };

    // UPDATE LOGIC for existing songs
    const newScore = getInstrumentCountFromProviderMusic(songData.instruments);
    const oldScore = getInstrumentCountFromDBSong(existing);

    // New version has FEWER instruments -> IGNORE completely
    if (newScore < oldScore) {
      result.ignored++;
      result.songIds.push(existing.id); // Still track the song id for linking
      continue;
    }

    let shouldUpdateSong = false;
    const updateData: Partial<NewSong> = {};
    let shouldReplaceDownloads = false;
    let shouldAddDownload = false;

    if (newScore > oldScore) {
      // New version has MORE instruments -> replace downloads and update diffs
      shouldReplaceDownloads = true;
      shouldUpdateSong = true;
      Object.assign(updateData, diffs);
    } else {
      // SAME instrument count -> check if we need to add a download link
      const existingLinksForSource = existing.downloads.filter(
        (d) => d.source === provider,
      );
      const firstDownloadUrl = songData.downloadUrls?.[0]?.url;
      const linkExists =
        firstDownloadUrl &&
        existingLinksForSource.some((d) => d.url === firstDownloadUrl);

      if (
        firstDownloadUrl &&
        (existingLinksForSource.length === 0 || !linkExists)
      ) {
        shouldAddDownload = true;
      }
    }

    // Check for missing metadata that can be filled
    if (songData.year && !existing.year) {
      updateData.year = songData.year;
      shouldUpdateSong = true;
    }
    if (albumId && !existing.albumId) {
      updateData.albumId = albumId;
      shouldUpdateSong = true;
    }
    if (genreId && !existing.genreId) {
      updateData.genreId = genreId;
      shouldUpdateSong = true;
    }
    if (songData.coverUrl && !existing.albumImageUrl) {
      updateData.albumImageUrl = songData.coverUrl;
      shouldUpdateSong = true;
    }
    if (songData.vocalParts && !existing.vocalParts) {
      updateData.vocalParts = songData.vocalParts;
      shouldUpdateSong = true;
    }

    // If nothing to do, track as ignored but still include song id
    if (!shouldUpdateSong && !shouldAddDownload && !shouldReplaceDownloads) {
      result.ignored++;
      result.songIds.push(existing.id);
      continue;
    }

    // Apply download operations
    const firstDownloadUrl = songData.downloadUrls?.[0]?.url;
    if (shouldReplaceDownloads && firstDownloadUrl) {
      transactionOps.push(
        db.delete(downloadUrl).where(eq(downloadUrl.songId, existing.id)),
      );
      transactionOps.push(
        db.insert(downloadUrl).values({
          id: randomUUID(),
          url: firstDownloadUrl,
          source: provider,
          songId: existing.id,
        }),
      );
    } else if (shouldAddDownload && firstDownloadUrl) {
      transactionOps.push(
        db.insert(downloadUrl).values({
          id: randomUUID(),
          url: firstDownloadUrl,
          source: provider,
          songId: existing.id,
        }),
      );
    }

    // Apply song update if needed
    if (shouldUpdateSong && Object.keys(updateData).length > 0) {
      transactionOps.push(
        db.update(song).set({ ...updateData, updatedAt: new Date() }).where(eq(song.id, existing.id)),
      );
    }

    result.updated++;
    result.songIds.push(existing.id);
  }

  // Execute all operations
  if (transactionOps.length > 0) {
    await db.transaction(async () => {
      await Promise.all(transactionOps);
    });
  }

  return result;
}
