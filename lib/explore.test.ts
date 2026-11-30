import { describe, expect, it } from "vitest";
import {
  collectionKey,
  collectionQuery,
  decadeRange,
  hueFor,
  isListId,
  normalizeSearchTerm,
  parseCollection,
  parseDecade,
  pickCovers,
} from "./explore";

const NOW = new Date("2026-06-01T00:00:00Z");
const params = (q: string) => new URLSearchParams(q);

describe("parseDecade", () => {
  it("accepts whole decades in range", () => {
    expect(parseDecade("1980", NOW)).toBe(1980);
    expect(parseDecade("1950", NOW)).toBe(1950);
    expect(parseDecade("2020", NOW)).toBe(2020);
  });

  it("rejects everything else", () => {
    for (const v of ["1985", "1940", "2030", "80s", "", null, undefined, "19800", "-1980", "1e3"]) {
      expect(parseDecade(v, NOW)).toBeNull();
    }
  });

  it("gives an inclusive year range", () => {
    expect(decadeRange(1990)).toEqual({ from: 1990, to: 1999 });
  });
});

describe("parseCollection", () => {
  it("reads each kind", () => {
    expect(parseCollection(params("c=genre&v=Rock"), NOW)).toEqual({ kind: "genre", value: "Rock" });
    expect(parseCollection(params("c=artist&v=Queen"), NOW)).toEqual({ kind: "artist", value: "Queen" });
    expect(parseCollection(params("c=decade&v=1980"), NOW)).toEqual({ kind: "decade", value: 1980 });
    expect(parseCollection(params("c=list&v=abc-123"), NOW)).toEqual({ kind: "list", value: "abc-123" });
    expect(parseCollection(params("c=origin&v=br"), NOW)).toEqual({ kind: "origin", value: "br" });
    expect(parseCollection(params("c=recent"), NOW)).toEqual({ kind: "recent" });
  });

  it("returns null for the shelves view or invalid values", () => {
    expect(parseCollection(params(""), NOW)).toBeNull();
    expect(parseCollection(params("c=genre"), NOW)).toBeNull();
    expect(parseCollection(params("c=genre&v=%20%20"), NOW)).toBeNull();
    expect(parseCollection(params("c=decade&v=1985"), NOW)).toBeNull();
    expect(parseCollection(params("c=list&v=../x"), NOW)).toBeNull();
    expect(parseCollection(params("c=drop&v=x"), NOW)).toBeNull();
    expect(parseCollection(params("c=origin&v=pt"), NOW)).toBeNull();
  });

  it("caps long values", () => {
    const c = parseCollection(params(`c=artist&v=${"a".repeat(500)}`), NOW);
    expect(c?.kind === "artist" && c.value.length).toBe(200);
  });
});

describe("collectionQuery / collectionKey", () => {
  it("round-trips through the URL", () => {
    const cases = [
      { kind: "genre", value: "Hip Hop & Rap" },
      { kind: "artist", value: "AC/DC" },
      { kind: "decade", value: 1970 },
      { kind: "list", value: "3f1c" },
      { kind: "search", value: "queen bohemian" },
      { kind: "origin", value: "br" },
      { kind: "recent" },
    ] as const;
    for (const c of cases) {
      expect(parseCollection(params(collectionQuery(c)), NOW)).toEqual(c);
    }
  });

  it("sets the table's own filter for genre and artist", () => {
    expect(params(collectionQuery({ kind: "genre", value: "Rock" })).get("genre")).toBe("Rock");
    expect(params(collectionQuery({ kind: "artist", value: "Muse" })).get("artist")).toBe("Muse");
    expect(params(collectionQuery({ kind: "decade", value: 1990 })).get("genre")).toBeNull();
  });

  it("keys differ per collection", () => {
    expect(collectionKey({ kind: "decade", value: 1980 })).not.toBe(collectionKey({ kind: "decade", value: 1990 }));
    expect(collectionKey({ kind: "recent" })).toBe("recent");
  });
});

describe("isListId", () => {
  it("accepts uuids and rejects odd input", () => {
    expect(isListId("0d9c6a3e-1b2c-4d5e-8f90-123456789abc")).toBe(true);
    expect(isListId("a b")).toBe(false);
    expect(isListId("")).toBe(false);
    expect(isListId(null)).toBe(false);
  });
});

describe("pickCovers", () => {
  it("keeps distinct http(s) urls up to the max", () => {
    expect(
      pickCovers(["https://a", null, "https://a", "javascript:x", "", "http://b", "https://c", "https://d", "https://e"]),
    ).toEqual(["https://a", "http://b", "https://c", "https://d"]);
    expect(pickCovers(null)).toEqual([]);
  });
});

describe("hueFor", () => {
  it("is stable and in range", () => {
    expect(hueFor("Rock")).toBe(hueFor("Rock"));
    expect(hueFor("Rock")).toBeGreaterThanOrEqual(0);
    expect(hueFor("Rock")).toBeLessThan(360);
  });
});

describe("search collection", () => {
  it("passes the query to the table as q", () => {
    expect(params(collectionQuery({ kind: "search", value: "muse" })).get("q")).toBe("muse");
  });
});

describe("normalizeSearchTerm", () => {
  it("trims, collapses spaces and caps the length", () => {
    expect(normalizeSearchTerm("  the   beatles ")).toBe("the beatles");
    expect(normalizeSearchTerm("x".repeat(300))?.length).toBe(100);
  });

  it("returns null when too short", () => {
    expect(normalizeSearchTerm("a")).toBeNull();
    expect(normalizeSearchTerm("   ")).toBeNull();
    expect(normalizeSearchTerm(null)).toBeNull();
  });
});
