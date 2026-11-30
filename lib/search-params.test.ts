import { describe, expect, it } from "vitest";
import {
  canonicalSearchString,
  defaultSearchState,
  hasActiveFilters,
  parseSearchParams,
  serializeSearchState,
  MAX_FILTER_LENGTH,
  MAX_QUERY_LENGTH,
} from "./search-params";

const parse = (s: string) => parseSearchParams(new URLSearchParams(s));

describe("parseSearchParams", () => {
  it("returns defaults for an empty URL", () => {
    expect(parse("")).toEqual(defaultSearchState());
  });

  it("reads every param", () => {
    const s = parse(
      "q=queen&genre=Rock&source=enchor&inst=guitar,drums&artist=A&album=B&charter=C&sort=name&order=asc&installed=1",
    );
    expect(s).toEqual({
      query: "queen",
      genre: "Rock",
      source: "enchor",
      instruments: ["guitar", "drums"],
      artist: "A",
      album: "B",
      charter: "C",
      sortBy: "name",
      sortOrder: "asc",
      installed: true,
    });
  });

  it("drops unknown values", () => {
    const s = parse("source=evil&inst=guitar,lasers,guitar&sort=password&order=sideways&installed=true");
    expect(s.source).toBe("");
    expect(s.instruments).toEqual(["guitar"]);
    expect(s.sortBy).toBe("createdAt");
    expect(s.sortOrder).toBe("desc");
    expect(s.installed).toBe(false);
  });

  it("caps string lengths", () => {
    const s = parse(`q=${"x".repeat(500)}&genre=${"y".repeat(500)}`);
    expect(s.query).toHaveLength(MAX_QUERY_LENGTH);
    expect(s.genre).toHaveLength(MAX_FILTER_LENGTH);
  });

  it("defaults the sort to relevance when searching, and an explicit sort wins", () => {
    expect(parse("q=abc").sortBy).toBe("relevance");
    expect(parse("q=abc&sort=name").sortBy).toBe("name");
    expect(parse("sort=relevance").sortBy).toBe("relevance");
  });
});

describe("serializeSearchState", () => {
  it("omits defaults", () => {
    expect(serializeSearchState(defaultSearchState())).toBe("");
    expect(
      serializeSearchState({ ...defaultSearchState(), query: "a", sortBy: "relevance" }),
    ).toBe("q=a");
  });

  it("round-trips", () => {
    const state = {
      query: "a & b",
      genre: "Hip Hop",
      source: "rhythmverse",
      instruments: ["bass", "keys"],
      artist: "X",
      album: "Y",
      charter: "Z",
      sortBy: "artist" as const,
      sortOrder: "asc" as const,
      installed: true,
    };
    expect(parse(serializeSearchState(state))).toEqual(state);
  });

  it("keeps an explicit non-default sort while searching", () => {
    const s = { ...defaultSearchState(), query: "a", sortBy: "createdAt" as const };
    expect(parse(serializeSearchState(s)).sortBy).toBe("createdAt");
  });

  it("preserves unrelated params and replaces ours", () => {
    const out = new URLSearchParams(
      serializeSearchState({ ...defaultSearchState(), genre: "Rock" }, "utm=1&genre=Old&q=gone"),
    );
    expect(out.get("utm")).toBe("1");
    expect(out.get("genre")).toBe("Rock");
    expect(out.has("q")).toBe(false);
  });

  it("canonical string ignores unrelated params", () => {
    expect(canonicalSearchString(parse("utm=1&q=a"))).toBe(canonicalSearchString(parse("q=a")));
  });
});

describe("hasActiveFilters", () => {
  it("is false for defaults and true for any filter", () => {
    expect(hasActiveFilters(defaultSearchState())).toBe(false);
    expect(hasActiveFilters({ ...defaultSearchState(), source: "enchor" })).toBe(true);
    expect(hasActiveFilters({ ...defaultSearchState(), installed: true })).toBe(true);
    expect(hasActiveFilters({ ...defaultSearchState(), sortBy: "name" })).toBe(false);
  });
});
