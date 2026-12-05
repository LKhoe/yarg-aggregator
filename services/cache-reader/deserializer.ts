import { CacheHandler, CacheVersionError } from "./Song/Cache/CacheHandler";
import type { SongEntry } from "./Song/Entries/SongEntry";
import { UnpackedIniEntry } from "./Song/Entries/UnpackedIniEntry";
import { SngEntry } from "./Song/Entries/SngEntry";

// =============================================================================
// Public interface of the cache reader: flat records and typed errors.
// The entry class tree, version branches and CacheReadStrings stay internal.
// =============================================================================

/** Difficulty (intensity) per instrument; null when the song has no such part */
export interface InstrumentDifficulties {
  guitar: number | null;
  bass: number | null;
  drums: number | null;
  keys: number | null;
  vocals: number | null;
}

export type InstalledSongKind = "ini" | "sng" | "con";

export interface InstalledSongRecord {
  title: string;
  artist: string;
  album: string;
  genre: string;
  /** Parsed release year, null when empty or not a number */
  year: number | null;
  charter: string;
  lengthMs: number;
  /** Folder (ini), .sng file or CON path the song was scanned from */
  location: string;
  /** Hex of the 20-byte chart hash */
  hash: string;
  kind: InstalledSongKind;
  /** Best variant per instrument (Five fret, else Six fret; 4-lane, 5-lane, Pro, then Elite drums; ...); 0 when charted without a rating */
  instruments: InstrumentDifficulties;
  /** 2 with harmony vocals, 1 with lead vocals, null without vocals */
  vocalParts: 1 | 2 | null;
}

export interface YargCacheContents {
  songs: InstalledSongRecord[];
  /** Entries that could not be parsed individually (the rest were read) */
  skipped: number;
}

export type CacheReadErrorKind = "unsupported_version" | "corrupt";

export class CacheReadError extends Error {
  readonly kind: CacheReadErrorKind;
  /** Only for `unsupported_version` */
  readonly found?: string;
  readonly expected?: string;

  constructor(
    kind: CacheReadErrorKind,
    message: string,
    details: { found?: string; expected?: string } = {},
  ) {
    super(message);
    this.name = "CacheReadError";
    this.kind = kind;
    this.found = details.found;
    this.expected = details.expected;
  }
}

/**
 * Reads a YARG `songcache.bin`.
 * Throws CacheReadError (`unsupported_version` or `corrupt`). Entries that fail on
 * their own are counted in `skipped` instead of failing the whole file.
 */
export async function readYargCache(bytes: Blob): Promise<YargCacheContents> {
  const handler = new CacheHandler();
  try {
    await CacheHandler.QuickScan(handler, bytes);
  } catch (err) {
    if (err instanceof CacheVersionError) {
      throw new CacheReadError("unsupported_version", err.message, {
        found: err.found,
        expected: err.expected,
      });
    }
    throw new CacheReadError(
      "corrupt",
      err instanceof Error ? err.message : "Unreadable song cache",
    );
  }
  return {
    songs: handler.cacheEntries.map(toRecord),
    skipped: handler.skippedEntries,
  };
}

// =============================================================================
// Entry → record
// =============================================================================

/**
 * One part as the fallback reads it. `SubTracks` is the bitmask of charted difficulties
 * (or harmony parts) and is what tells whether the part exists: `Intensity` is only the
 * song.ini `diff_*` rating, which can be missing (-1) on a charted part and is copied to
 * variants that have no notes. The legacy wire shape has no `SubTracks`; there the
 * intensity alone decides.
 */
export interface PartIntensity {
  Intensity: number;
  SubTracks?: number;
}

/** The part fields the fallback reads; AvailableParts and the legacy wire shape both fit */
export type IntensityParts = Record<
  | "FiveFretGuitar"
  | "SixFretGuitar"
  | "FiveFretBass"
  | "SixFretBass"
  | "FourLaneDrums"
  | "FiveLaneDrums"
  | "ProDrums"
  | "Keys"
  | "ProKeys"
  | "LeadVocals"
  | "HarmonyVocals",
  PartIntensity
> & { EliteDrums?: PartIntensity };

function isPresent(part: PartIntensity): boolean {
  return part.SubTracks === undefined ? part.Intensity >= 0 : part.SubTracks > 0;
}

/**
 * Difficulty of the first variant that exists, null when none does. A charted part
 * without a rating gets the rating of a sibling variant (diff_drums covers 4-lane,
 * 5-lane and pro), else 0: it still counts as present.
 */
function best(...variants: PartIntensity[]): number | null {
  const present = variants.filter(isPresent);
  if (present.length === 0) return null;
  const rated =
    present.find((p) => p.Intensity >= 0) ??
    variants.find((p) => p.Intensity >= 0);
  return rated ? rated.Intensity : 0;
}

/** The "best instrument variant" fallback, applied once for every consumer */
export function instrumentDifficulties(
  parts: IntensityParts,
): InstrumentDifficulties {
  return {
    guitar: best(parts.FiveFretGuitar, parts.SixFretGuitar),
    bass: best(parts.FiveFretBass, parts.SixFretBass),
    drums: best(
      parts.FourLaneDrums,
      parts.FiveLaneDrums,
      parts.ProDrums,
      // not in the legacy wire shape
      ...(parts.EliteDrums ? [parts.EliteDrums] : []),
    ),
    keys: best(parts.Keys, parts.ProKeys),
    vocals: best(parts.LeadVocals, parts.HarmonyVocals),
  };
}

/** 2 with harmony vocals, 1 with lead vocals, null without vocals */
export function vocalPartsOf(parts: IntensityParts): 1 | 2 | null {
  return isPresent(parts.HarmonyVocals)
    ? 2
    : isPresent(parts.LeadVocals)
      ? 1
      : null;
}

function toRecord(entry: SongEntry): InstalledSongRecord {
  const meta = entry._metadata;
  const parts = entry._parts;
  const year = parseInt(meta.Year, 10);

  let kind: InstalledSongKind = "con";
  let location = meta.Location || "";
  if (entry instanceof UnpackedIniEntry) {
    kind = "ini";
    location = entry.Directory;
  } else if (entry instanceof SngEntry) {
    kind = "sng";
    location = entry.Location;
  }

  return {
    title: meta.Name,
    artist: meta.Artist,
    album: meta.Album,
    genre: meta.Genre,
    year: Number.isNaN(year) ? null : year,
    charter: meta.Charter,
    lengthMs: Number(meta.SongLength),
    location,
    hash: Array.from(entry._hash, (b) => b.toString(16).padStart(2, "0")).join(
      "",
    ),
    kind,
    instruments: instrumentDifficulties(parts),
    vocalParts: vocalPartsOf(parts),
  };
}
