// Pure helpers for the /explore page: the collection a card opens and the decade filter.
// Everything read from the URL is untrusted and validated here.

export const MIN_DECADE = 1950;
export const MAX_FILTER_LENGTH = 200;

/** A group of songs a card opens in the list view. */
export type ExploreCollection =
  | { kind: "genre"; value: string }
  | { kind: "artist"; value: string }
  | { kind: "decade"; value: number }
  | { kind: "list"; value: string }
  | { kind: "origin"; value: "br" }
  | { kind: "search"; value: string }
  | { kind: "recent" };

export interface ExploreCover {
  name: string;
  count: number;
  covers: string[];
}

export interface ExploreDecade {
  decade: number;
  count: number;
  covers: string[];
}

/** Songs of artists marked Brazilian (artist.origin), and the artists with the most of them. */
export interface ExploreOrigin {
  count: number;
  covers: string[];
  artists: ExploreCover[];
}

export interface ExploreData {
  genres: ExploreCover[];
  artists: ExploreCover[];
  decades: ExploreDecade[];
  /** Null (or missing, in a cache written before it existed) when no artist is marked Brazilian. */
  brazil?: ExploreOrigin | null;
  generatedAt: string;
}

const LIST_ID_REGEX = /^[A-Za-z0-9-]{1,64}$/;

/** Latest decade that can hold songs (the current one). */
export function maxDecade(now = new Date()): number {
  return Math.floor(now.getFullYear() / 10) * 10;
}

/** "1980" → 1980; anything that is not a whole decade in range → null. */
export function parseDecade(raw: string | null | undefined, now = new Date()): number | null {
  if (!raw || !/^\d{4}$/.test(raw)) return null;
  const n = Number(raw);
  if (n % 10 !== 0 || n < MIN_DECADE || n > maxDecade(now)) return null;
  return n;
}

/** Inclusive year range of a decade. */
export function decadeRange(decade: number): { from: number; to: number } {
  return { from: decade, to: decade + 9 };
}

export function isListId(raw: string | null | undefined): raw is string {
  return !!raw && LIST_ID_REGEX.test(raw);
}

/** Reads the `c` (kind) and `v` (value) URL params; null = the shelves view. */
export function parseCollection(
  params: { get(name: string): string | null },
  now = new Date(),
): ExploreCollection | null {
  const kind = params.get("c");
  const raw = params.get("v")?.trim() ?? "";
  switch (kind) {
    case "genre":
    case "artist":
    case "search":
      return raw ? { kind, value: raw.slice(0, MAX_FILTER_LENGTH) } : null;
    case "decade": {
      const d = parseDecade(raw, now);
      return d === null ? null : { kind, value: d };
    }
    case "list":
      return isListId(raw) ? { kind, value: raw } : null;
    case "origin":
      return raw === "br" ? { kind, value: raw } : null;
    case "recent":
      return { kind };
    default:
      return null;
  }
}

/**
 * URL query for a collection. Genre and artist also set the music table's own filter
 * params, so the table opens already filtered; decade, list and origin are passed as a scope.
 */
export function collectionQuery(c: ExploreCollection): string {
  const p = new URLSearchParams({ c: c.kind });
  if (c.kind !== "recent") p.set("v", String(c.value));
  if (c.kind === "genre") p.set("genre", c.value);
  if (c.kind === "artist") p.set("artist", c.value);
  if (c.kind === "search") p.set("q", c.value);
  return p.toString();
}

/** Stable key: remounts the table when the collection changes. */
export function collectionKey(c: ExploreCollection): string {
  return c.kind === "recent" ? "recent" : `${c.kind}:${c.value}`;
}

/** Up to `max` distinct, non-empty http(s) cover URLs, in order. */
export function pickCovers(urls: (string | null | undefined)[] | null | undefined, max = 4): string[] {
  const out: string[] = [];
  for (const u of urls ?? []) {
    if (!u || !/^https?:\/\//i.test(u) || out.includes(u)) continue;
    out.push(u);
    if (out.length === max) break;
  }
  return out;
}

/** Name the Favorites list's art is coloured by, so the sidebar, tiles and header share one colour. */
export const FAVORITES_ART = "favorites";

/** Hue (0–359) derived from a name: each card gets its own stable colour. */
export function hueFor(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
}

export const MIN_SEARCH_LENGTH = 2;
export const MAX_SEARCH_LENGTH = 100;

/** Trims and collapses spaces; null when too short to search (fewer than 2 characters). */
export function normalizeSearchTerm(raw: string | null | undefined): string | null {
  const term = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SEARCH_LENGTH);
  return term.length >= MIN_SEARCH_LENGTH ? term : null;
}

export interface ArtistHit {
  name: string;
  count: number;
  cover: string | null;
}
