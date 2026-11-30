// Pure helpers that map the music search/filter state to and from URL search params.
// Everything read from the URL is untrusted: it is validated here, never used raw.

export const SORT_COLUMNS = ["name", "artist", "album", "createdAt", "relevance"] as const;
export const SORT_ORDERS = ["asc", "desc"] as const;
export const SOURCES = ["enchor", "rhythmverse"] as const;
export const SEARCH_INSTRUMENTS = [
  "guitar",
  "bass",
  "drums",
  "vocals",
  "keys",
  "harmony",
] as const;

export const MAX_QUERY_LENGTH = 100;
export const MAX_FILTER_LENGTH = 200;

export type SortColumn = (typeof SORT_COLUMNS)[number];
export type SortOrder = (typeof SORT_ORDERS)[number];

export interface SearchState {
  query: string;
  genre: string;
  source: string; // "" or one of SOURCES
  instruments: string[];
  artist: string;
  album: string;
  charter: string;
  sortBy: SortColumn;
  sortOrder: SortOrder;
  installed: boolean;
}

/** URL keys owned by the search state; other params in the URL are left alone. */
export const SEARCH_PARAM_KEYS = [
  "q",
  "genre",
  "source",
  "inst",
  "artist",
  "album",
  "charter",
  "sort",
  "order",
  "installed",
] as const;

type ParamsLike = { get(name: string): string | null };

/** Default sort: relevance while searching, newest first otherwise. */
export function defaultSort(query: string): { sortBy: SortColumn; sortOrder: SortOrder } {
  return { sortBy: query ? "relevance" : "createdAt", sortOrder: "desc" };
}

export function defaultSearchState(): SearchState {
  return {
    query: "",
    genre: "",
    source: "",
    instruments: [],
    artist: "",
    album: "",
    charter: "",
    ...defaultSort(""),
    installed: false,
  };
}

function text(params: ParamsLike, key: string, max: number): string {
  const v = params.get(key);
  return v ? v.trim().slice(0, max) : "";
}

export function parseSearchParams(params: ParamsLike): SearchState {
  const query = text(params, "q", MAX_QUERY_LENGTH);

  const rawSource = params.get("source") ?? "";
  const source = (SOURCES as readonly string[]).includes(rawSource) ? rawSource : "";

  const instruments: string[] = [];
  for (const i of (params.get("inst") ?? "").split(",")) {
    if ((SEARCH_INSTRUMENTS as readonly string[]).includes(i) && !instruments.includes(i)) {
      instruments.push(i);
    }
  }

  const def = defaultSort(query);
  const rawSort = params.get("sort") ?? "";
  const sortBy = (SORT_COLUMNS as readonly string[]).includes(rawSort)
    ? (rawSort as SortColumn)
    : def.sortBy;
  const rawOrder = params.get("order") ?? "";
  const sortOrder = (SORT_ORDERS as readonly string[]).includes(rawOrder)
    ? (rawOrder as SortOrder)
    : def.sortOrder;

  return {
    query,
    genre: text(params, "genre", MAX_FILTER_LENGTH),
    source,
    instruments,
    artist: text(params, "artist", MAX_FILTER_LENGTH),
    album: text(params, "album", MAX_FILTER_LENGTH),
    charter: text(params, "charter", MAX_FILTER_LENGTH),
    sortBy,
    sortOrder,
    installed: params.get("installed") === "1",
  };
}

/**
 * Writes the state into `base` (other params are preserved) and returns the
 * query string without a leading "?". Defaults are omitted to keep URLs short.
 */
export function serializeSearchState(
  state: SearchState,
  base?: URLSearchParams | string,
): string {
  const out = new URLSearchParams(base);
  for (const k of SEARCH_PARAM_KEYS) out.delete(k);

  const query = state.query.trim().slice(0, MAX_QUERY_LENGTH);
  if (query) out.set("q", query);
  if (state.genre) out.set("genre", state.genre.slice(0, MAX_FILTER_LENGTH));
  if (state.source) out.set("source", state.source);
  if (state.instruments.length > 0) out.set("inst", state.instruments.join(","));
  if (state.artist) out.set("artist", state.artist.slice(0, MAX_FILTER_LENGTH));
  if (state.album) out.set("album", state.album.slice(0, MAX_FILTER_LENGTH));
  if (state.charter) out.set("charter", state.charter.slice(0, MAX_FILTER_LENGTH));

  const def = defaultSort(query);
  if (state.sortBy !== def.sortBy) out.set("sort", state.sortBy);
  if (state.sortOrder !== def.sortOrder) out.set("order", state.sortOrder);
  if (state.installed) out.set("installed", "1");

  return out.toString();
}

/** Canonical string of only the search keys, used to tell our own writes from outside navigation. */
export function canonicalSearchString(state: SearchState): string {
  return serializeSearchState(state);
}

export function hasActiveFilters(state: SearchState): boolean {
  return (
    !!state.query ||
    !!state.genre ||
    !!state.source ||
    state.instruments.length > 0 ||
    !!state.artist ||
    !!state.album ||
    !!state.charter ||
    state.installed
  );
}
