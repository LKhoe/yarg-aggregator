import type { ProviderMusic } from "@/types";
import { decode } from "he";
import { preferUnlossy } from "@/services/names/name-key";
import { InvalidResponseError, ProviderFetchError } from "./http";
import {
  EntryError,
  optionalText,
  parseDate,
  parseEntries,
  requireText,
  toFiniteNumber,
  type ProviderAdapter,
} from "./types";

const RHYTHMVERSE_BASE_URL = "https://rhythmverse.co";
const RHYTHMVERSE_API_URL = "https://rhythmverse.co/api/yarg/songfiles/list";

export interface RhythmVerseResponse {
  status: string;
  data: {
    records: {
      total_available: number;
      total_filtered: number;
      returned: number;
    };
    pagination: {
      start: number;
      records: string;
      /** A string when it echoes the request, a number when the API capped it */
      page: string | number;
    };
    songs: RhythmVerseSongEntry[];
  };
}

export interface RhythmVerseSongEntry {
  data: {
    song_id: number;
    title: string;
    artist: string;
    album: string;
    diff_drums: string | null;
    diff_guitar: string | null;
    diff_bass: string | null;
    diff_vocals: string | null;
    diff_keys: string | null;
    diff_prokeys: string | null;
    vocal_parts: string | null;
    charter?: string;
    album_art: string | null;
    record_updated: string; // timestamp
  };
  file: {
    file_title: string;
    file_artist: string;
    file_album: string;
    file_year: number;
    file_genre: string;
    file_name: string;
    file_url: string;
    download_page_url_full: string;
    download_url: string;
    record_updated: string; // "2023-01-06 22:14:46"
    update_date: string; // "2023-01-06 22:14:46"
    author?: {
      name: string;
    };
    diff_drums?: number | null;
    diff_guitar?: number | null;
    diff_bass?: number | null;
    diff_vocals?: number | null;
    diff_keys?: number | null;
    diff_prokeys?: number | null;
    vocal_parts_authored?: string | null;
  };
}

const text = (value: unknown) => {
  const raw = optionalText(value);
  return raw === null ? null : optionalText(decode(raw));
};

/** The file's value, unless it is a lossy copy of the song record's value */
const pick = (fromFile: string | null, fromData: string | null) =>
  fromFile === null ? fromData : preferUnlossy(fromFile, fromData);

function coverUrl(albumArt: unknown) {
  const path = optionalText(albumArt);
  if (!path) return "";
  return /^https?:\/\//.test(path) ? path : `${RHYTHMVERSE_BASE_URL}${path}`;
}

export function parseRhythmverseSong(entry: RhythmVerseSongEntry): ProviderMusic {
  if (!entry || typeof entry !== "object") throw new EntryError("Not an object");
  const data = entry.data ?? ({} as RhythmVerseSongEntry["data"]);
  const file = entry.file;
  if (!file || typeof file !== "object") throw new EntryError("Missing file data");

  // Prefer file data, fallback to data. The file's fields come from the uploaded chart's metadata and
  // sometimes lost their non-ASCII characters ("N?o Deixo N?o"); the song record keeps them ("Não Deixo Não").
  const name = requireText(pick(text(file.file_title), text(data.title)), "title");
  const artist = requireText(pick(text(file.file_artist), text(data.artist)), "artist");
  const downloadUrl = requireText(file.download_page_url_full, "download link");

  const drums = parseDifficulty(data.diff_drums) ?? parseDifficulty(file.diff_drums);
  const bass = parseDifficulty(data.diff_bass) ?? parseDifficulty(file.diff_bass);
  const guitar =
    parseDifficulty(data.diff_guitar) ?? parseDifficulty(file.diff_guitar);
  const keys =
    parseDifficulty(data.diff_prokeys) ??
    parseDifficulty(data.diff_keys) ??
    parseDifficulty(file.diff_prokeys) ??
    parseDifficulty(file.diff_keys);
  const vocals =
    parseDifficulty(data.diff_vocals) ?? parseDifficulty(file.diff_vocals);
  const vocalParts =
    parseDifficulty(data.vocal_parts) ??
    parseDifficulty(file.vocal_parts_authored);

  return {
    name,
    artist,
    album: pick(text(file.file_album), text(data.album)),
    coverUrl: coverUrl(data.album_art),
    downloadUrls: [{ url: downloadUrl, source: "rhythmverse" }],
    sourceUpdatedAt: parseDate(file.update_date) ?? parseDate(file.record_updated),
    year: toFiniteNumber(file.file_year) || null,
    genre: text(file.file_genre),
    charter: text(file.author?.name),
    vocalParts,
    instruments: { drums, bass, guitar, keys, vocals },
  };
}

const describeRhythmverseSong = (entry: RhythmVerseSongEntry) => ({
  title: optionalText(entry?.file?.file_title ?? entry?.data?.title) ?? undefined,
  artist:
    optionalText(entry?.file?.file_artist ?? entry?.data?.artist) ?? undefined,
});

/**
 * The API serves at most this many entries per query: past it, every page
 * number returns the last allowed page again (seen at page 251 with 100/page).
 */
export const RHYTHMVERSE_MAX_RECORDS = 25_000;
const PAGE_SIZE = 100;
const MAX_PAGES = RHYTHMVERSE_MAX_RECORDS / PAGE_SIZE;
/** Pages read from both ends overlap by this much, so nothing slips at the seam */
const SEAM_OVERLAP_PAGES = 1;

type SortOrder = "DESC" | "ASC";

interface RhythmverseRequestMeta extends Record<string, unknown> {
  /** Page the API must serve, in `order` */
  apiPage: number;
  order: SortOrder;
}

/**
 * The adapter exposes one newest-first listing longer than the API's cap:
 *
 * - Pages 1..MAX_PAGES are the API's own pages sorted by update date, newest first.
 * - When the source holds more than that, the rest is read from the other end
 *   (oldest first, entries reversed), so page MAX_PAGES + 1 is the ascending page
 *   that reaches just past the seam and the last page is ascending page 1.
 *
 * The reported `total` adds the overlap page, so the runner's last page is the
 * ascending page 1. `knownTotal` is that reported (virtual) total.
 */
export function mapRhythmversePage(
  page: number,
  knownTotal: number | null,
): RhythmverseRequestMeta {
  if (page <= MAX_PAGES || knownTotal === null || knownTotal <= RHYTHMVERSE_MAX_RECORDS) {
    // Without a total the deep page is requested as is; parsePage then reports
    // the API's substitute page as an error instead of saving it silently
    return { apiPage: page, order: "DESC" };
  }
  const realTotal = knownTotal - SEAM_OVERLAP_PAGES * PAGE_SIZE;
  const ascendingPages = Math.ceil(realTotal / PAGE_SIZE) - MAX_PAGES + SEAM_OVERLAP_PAGES;
  return { apiPage: Math.max(1, ascendingPages - (page - MAX_PAGES) + 1), order: "ASC" };
}

/** The total the adapter reports for a source total, including the seam overlap */
export function virtualRhythmverseTotal(realTotal: number) {
  return realTotal > RHYTHMVERSE_MAX_RECORDS
    ? realTotal + SEAM_OVERLAP_PAGES * PAGE_SIZE
    : realTotal;
}

export const rhythmverseAdapter: ProviderAdapter = {
  source: "rhythmverse",
  label: "Rhythmverse",
  pageSize: PAGE_SIZE,
  buildRequest(page, { knownTotal }) {
    const meta = mapRhythmversePage(page, knownTotal);
    const body = new URLSearchParams();
    // Several instruments = songs charted for all of them (full band only)
    body.append("instrument[]", "bass");
    body.append("instrument[]", "drums");
    body.append("instrument[]", "guitar");
    body.append("instrument[]", "vocals");
    body.append("sort[0][sort_by]", "update_date");
    body.append("sort[0][sort_order]", meta.order);
    body.append("data_type", "full");
    body.append("page", meta.apiPage.toString());
    body.append("records", this.pageSize.toString());

    return {
      url: RHYTHMVERSE_API_URL,
      init: {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: body.toString(),
      },
      meta,
    };
  },
  parsePage(json, request) {
    const body = json as Partial<RhythmVerseResponse> | null;
    if (!body || typeof body !== "object") {
      throw new InvalidResponseError("RhythmVerse returned an empty body");
    }
    if (body.status !== "success") {
      throw new InvalidResponseError(
        `RhythmVerse returned status: ${String(body.status)}`,
      );
    }
    const songs = body.data?.songs;
    if (!Array.isArray(songs)) {
      throw new InvalidResponseError(
        `RhythmVerse returned an unexpected songs type: ${typeof songs}`,
      );
    }
    const meta = request.meta as RhythmverseRequestMeta | undefined;
    const servedPage = toFiniteNumber(body.data?.pagination?.page);
    if (meta && servedPage !== null && servedPage !== meta.apiPage) {
      throw new ProviderFetchError(
        `RhythmVerse served page ${servedPage} instead of ${meta.apiPage} (${meta.order}); its listing is capped at ${RHYTHMVERSE_MAX_RECORDS} entries`,
        "permanent",
      );
    }
    const entries = meta?.order === "ASC" ? [...songs].reverse() : songs;
    const { items, issues } = parseEntries(
      entries,
      parseRhythmverseSong,
      describeRhythmverseSong,
    );
    const total = toFiniteNumber(body.data?.records?.total_filtered);
    return {
      items,
      issues,
      total: total === null ? null : virtualRhythmverseTotal(total),
      rawCount: songs.length,
    };
  },
};

function parseDifficulty(
  diff: string | null | number | undefined,
): number | null {
  // Return a number [1-7] or null
  if (diff === null || diff === undefined) return null;
  if (typeof diff === "number") return diff === -1 || diff === 0 ? null : diff;
  const parsed = parseInt(diff, 10);
  return isNaN(parsed) || parsed === -1 || parsed === 0 ? null : parsed;
}
