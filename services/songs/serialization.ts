import type {
  InstalledSongRecord,
  InstrumentDifficulties,
} from "@/services/cache-reader/deserializer";

// =============================================================================
// Wire format for the browser → API upload (client-safe, no DB dependencies)
// =============================================================================

/** What the browser sends per song: just the fields the import uses (no paths or hashes) */
export interface SerializedInstalledSong {
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number | null;
  charter: string;
  instruments: InstrumentDifficulties;
  vocalParts: 1 | 2 | null;
}

/**
 * Legacy wire shape (raw metadata + per-part intensities), still accepted by the
 * server so a tab that was open across a deploy keeps working.
 */
export interface SerializedSongEntry {
  metadata: {
    Name: string;
    Artist: string;
    Album: string;
    Genre: string;
    Year: string;
    Charter: string;
  };
  parts: {
    FiveFretGuitar: { Intensity: number };
    FiveFretBass: { Intensity: number };
    SixFretGuitar: { Intensity: number };
    SixFretBass: { Intensity: number };
    FourLaneDrums: { Intensity: number };
    FiveLaneDrums: { Intensity: number };
    ProDrums: { Intensity: number };
    Keys: { Intensity: number };
    ProKeys: { Intensity: number };
    LeadVocals: { Intensity: number };
    HarmonyVocals: { Intensity: number };
  };
}

export function serializeInstalledSong(
  record: InstalledSongRecord,
): SerializedInstalledSong {
  return {
    title: record.title,
    artist: record.artist,
    album: record.album,
    genre: record.genre,
    year: record.year,
    charter: record.charter,
    instruments: record.instruments,
    vocalParts: record.vocalParts,
  };
}
