import type { ProviderMusic } from "@/types";
import { db } from "@/lib/db";
import { installation, installationSong, song } from "@/lib/db/schema";
import { eq, and, ne, inArray } from "drizzle-orm";
import { installationOnlySongs } from "./installation-only";
import { randomUUID } from "crypto";
import { instrumentDifficulties } from "@/services/cache-reader/deserializer";
import type {
  SerializedInstalledSong,
  SerializedSongEntry,
} from "./serialization";
import {
  normalizeProviderSongs,
  fetchArtistAliases,
  deduplicateSongs,
  fetchExistingSongs,
  resolveMetadata,
  insertNewSongs,
  type SongWithKey,
} from "./helpers";

// =============================================================================
// Types
// =============================================================================

export interface InstallationInfo {
  id?: string;
  name: string;
  path?: string;
}

export interface SongDetail {
  title: string;
  artist: string;
}

export interface InstalledSongsStats {
  added: number;
  updated: number;
  linked: number;
  details: {
    added: SongDetail[];
    updated: SongDetail[];
    linked: SongDetail[];
  };
}

// =============================================================================
// Installation Management
// =============================================================================

/**
 * Finds an existing installation by ID or creates a new one
 */
export async function getOrCreateInstallation(
  info: InstallationInfo,
): Promise<string> {
  // If ID is provided, try to find existing
  if (info.id) {
    const [existing] = await db
      .select()
      .from(installation)
      .where(eq(installation.id, info.id))
      .limit(1);
    if (existing) {
      return existing.id;
    }
  }

  // Create new installation
  const [created] = await db
    .insert(installation)
    .values({
      id: info.id || randomUUID(),
      name: info.name,
      path: info.path || null,
    })
    .returning({ id: installation.id });

  return created.id;
}

/**
 * Gets all installations from the database
 */
export async function getAllInstallations() {
  return db.select().from(installation).orderBy(installation.name);
}

/**
 * Renames an installation and/or makes it the default (or not). Making one the
 * default clears the flag on every other row in the same transaction, so the
 * partial unique index never sees two defaults. Returns null when it does not exist.
 */
export async function setInstallationFields(
  id: string,
  fields: { name?: string; isDefault?: boolean },
) {
  return db.transaction(async (tx) => {
    if (fields.isDefault) {
      await tx
        .update(installation)
        .set({ isDefault: false })
        .where(and(eq(installation.isDefault, true), ne(installation.id, id)));
    }
    const [row] = await tx
      .update(installation)
      .set({ ...fields, updatedAt: new Date() })
      .where(eq(installation.id, id))
      .returning();
    return row ?? null;
  });
}

/**
 * Deletes an installation together with the songs only it brought in.
 *
 * Songs have no source column: a provider fetch adds a `download_url` (and
 * usually a cover) when it finds the same song, so a song linked to this
 * installation with no download URL, no album image and no link to any other
 * installation exists only because of this installation. Those are deleted
 * (their list items and links cascade); every other song is only unlinked.
 * Artists/albums/genres left without songs are removed by `dedupe-names` on
 * the next container start.
 *
 * Returns null when the installation does not exist.
 */
export async function deleteInstallation(
  id: string,
): Promise<{ deletedSongs: number } | null> {
  return db.transaction(async (tx) => {
    const orphanSongs = await installationOnlySongs(tx, id);

    const deleted = await tx
      .delete(installation)
      .where(eq(installation.id, id))
      .returning({ id: installation.id });
    if (deleted.length === 0) return null;

    const songIds = [...new Set(orphanSongs.map((s) => s.id))];
    for (let i = 0; i < songIds.length; i += 1000) {
      await tx.delete(song).where(inArray(song.id, songIds.slice(i, i + 1000)));
    }
    return { deletedSongs: songIds.length };
  });
}

// =============================================================================
// Uploaded song → ProviderMusic
// =============================================================================

export type UploadedSong = SerializedInstalledSong | SerializedSongEntry;

const asText = (v: unknown): string => (typeof v === "string" ? v : "");

function asDifficulty(v: unknown): number | null {
  return typeof v === "number" && v >= 0 ? v : null;
}

/**
 * Converts one uploaded song (current flat shape or the legacy metadata/parts
 * shape) to ProviderMusic. Returns null for an entry that is not a song.
 */
export function uploadedSongToProviderMusic(
  entry: UploadedSong,
): ProviderMusic | null {
  try {
    return convertUploadedSong(entry);
  } catch {
    return null; // malformed legacy parts
  }
}

function convertUploadedSong(entry: UploadedSong): ProviderMusic | null {
  let flat: SerializedInstalledSong;
  const raw = entry as unknown as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object") return null;

  if ("metadata" in raw && "parts" in raw) {
    const legacy = entry as SerializedSongEntry;
    if (!legacy.metadata || !legacy.parts) return null;
    const meta = legacy.metadata;
    const year = parseInt(meta.Year, 10);
    flat = {
      title: asText(meta.Name),
      artist: asText(meta.Artist),
      album: asText(meta.Album),
      genre: asText(meta.Genre),
      year: Number.isNaN(year) ? null : year,
      charter: asText(meta.Charter),
      instruments: instrumentDifficulties(legacy.parts),
      vocalParts:
        legacy.parts.HarmonyVocals.Intensity >= 0
          ? 2
          : legacy.parts.LeadVocals.Intensity >= 0
            ? 1
            : null,
    };
  } else {
    const song = entry as SerializedInstalledSong;
    const ins = (song.instruments ?? {}) as Partial<
      SerializedInstalledSong["instruments"]
    >;
    flat = {
      title: asText(song.title),
      artist: asText(song.artist),
      album: asText(song.album),
      genre: asText(song.genre),
      year: typeof song.year === "number" ? song.year : null,
      charter: asText(song.charter),
      instruments: {
        guitar: asDifficulty(ins.guitar),
        bass: asDifficulty(ins.bass),
        drums: asDifficulty(ins.drums),
        keys: asDifficulty(ins.keys),
        vocals: asDifficulty(ins.vocals),
      },
      vocalParts:
        song.vocalParts === 1 || song.vocalParts === 2 ? song.vocalParts : null,
    };
  }

  return {
    name: flat.title,
    artist: flat.artist,
    album: flat.album || null,
    genre: flat.genre || null,
    year: flat.year,
    charter: flat.charter || null,
    coverUrl: "", // Cache doesn't contain cover URLs
    downloadUrls: [], // Installed songs don't have download URLs
    sourceUpdatedAt: null,
    vocalParts: flat.vocalParts,
    instruments: flat.instruments,
  };
}

/**
 * Processes installed songs uploaded by the browser (for API use)
 */
export async function processSerializedInstalledSongs(
  installationInfo: InstallationInfo,
  uploadedSongs: UploadedSong[],
): Promise<InstalledSongsStats> {
  const stats: InstalledSongsStats = {
    added: 0,
    updated: 0,
    linked: 0,
    details: { added: [], updated: [], linked: [] },
  };

  if (uploadedSongs.length === 0) {
    return stats;
  }

  // Convert uploaded songs to ProviderMusic
  const providerSongs = uploadedSongs
    .map(uploadedSongToProviderMusic)
    .filter((s): s is ProviderMusic => s !== null);

  // Step 2: Normalize and deduplicate
  const songsWithKeysRaw = normalizeProviderSongs(
    providerSongs,
    await fetchArtistAliases(providerSongs),
  );
  const songsWithKeys = deduplicateSongs(songsWithKeysRaw);
  const keys = songsWithKeys.map((s) => s.key);

  // Step 3: Fetch existing songs
  const existingMap = await fetchExistingSongs(keys);

  // Step 4: Resolve metadata (Artists, Albums, Genres)
  // Existing songs are only linked, never updated: resolve names for the new ones only.
  const metadata = await resolveMetadata(
    songsWithKeys.filter((s) => !existingMap.has(s.key)),
  );

  // Step 5: Separate new and existing songs
  const newSongs: SongWithKey[] = [];
  const existingSongIds: string[] = [];

  for (const songData of songsWithKeys) {
    const existing = existingMap.get(songData.key);
    if (!existing) {
      newSongs.push(songData);
    } else {
      existingSongIds.push(existing.id);
      stats.updated++;
      stats.details.updated.push({
        title: songData.name,
        artist: songData.artist,
      });
    }
  }

  // Step 6: Insert new songs
  const insertedSongs = await insertNewSongs(newSongs, metadata, "local");
  stats.added = insertedSongs.length;
  for (const songData of newSongs) {
    stats.details.added.push({
      title: songData.name,
      artist: songData.artist,
    });
  }

  // Build a map from songId to song detail for linked tracking
  const songIdToDetail = new Map<string, SongDetail>();
  for (let i = 0; i < insertedSongs.length; i++) {
    songIdToDetail.set(insertedSongs[i].id, {
      title: newSongs[i].name,
      artist: newSongs[i].artist,
    });
  }
  for (let i = 0; i < existingSongIds.length; i++) {
    const songData = songsWithKeys.find(
      (s) => existingMap.get(s.key)?.id === existingSongIds[i],
    );
    if (songData) {
      songIdToDetail.set(existingSongIds[i], {
        title: songData.name,
        artist: songData.artist,
      });
    }
  }

  // Collect all song IDs
  const allSongIds = [...insertedSongs.map((s) => s.id), ...existingSongIds];

  // Step 7: Get or create installation
  const installationId = await getOrCreateInstallation(installationInfo);

  // Step 8: Link songs to installation
  if (allSongIds.length > 0) {
    const existingLinks = await db
      .select({ songId: installationSong.songId })
      .from(installationSong)
      .where(
        and(
          eq(installationSong.installationId, installationId),
          inArray(installationSong.songId, allSongIds),
        ),
      );

    const existingLinkedSongIds = new Set(existingLinks.map((l) => l.songId));
    const songsToLink = allSongIds.filter(
      (id) => !existingLinkedSongIds.has(id),
    );

    if (songsToLink.length > 0) {
      await db.insert(installationSong).values(
        songsToLink.map((songId) => ({
          id: randomUUID(),
          installationId,
          songId,
        })),
      );
      stats.linked = songsToLink.length;
      for (const songId of songsToLink) {
        const detail = songIdToDetail.get(songId);
        if (detail) {
          stats.details.linked.push(detail);
        }
      }
    }
  }

  return stats;
}
