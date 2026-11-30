import { describe, expect, it } from "vitest";
import { buildSuggestions, signatureOf } from "./review";
import { nameKey } from "./name-key";
import type { NameRow } from "./merge-plan";

const row = (id: string, name: string, songs: number): NameRow => ({ id, name, songs, nameKey: nameKey(name) });

describe("buildSuggestions", () => {
  const rows = [
    row("a", "Jay-Z & Linkin Park", 3),
    row("b", "Jay-Z, Linkin Park", 5),
    row("c", "Coheed and Cambria", 89),
    row("d", "Coheed & Cambria", 1),
    row("e", "Metallica", 40),
    row("f", "Man�", 1),
    row("g", "Maná", 12),
    row("h", "Mane", 2),
  ];

  it("suggests level-5 groups and ambiguous lossy names, biggest first, most songs on top", () => {
    const s = buildSuggestions(rows);
    expect(s.map((x) => x.members.map((m) => m.id))).toEqual([["c", "d"], ["g", "h", "f"], ["b", "a"]]);
    expect(s.map((x) => x.reason)).toEqual(["collab", "lossy", "collab"]);
  });

  it("never suggests rows that already share a key or stand alone", () => {
    expect(buildSuggestions([row("e", "Metallica", 1)])).toEqual([]);
  });

  it("skips dismissed groups", () => {
    const ignored = new Set([signatureOf([nameKey("Coheed and Cambria"), nameKey("Coheed & Cambria")])]);
    expect(buildSuggestions(rows, ignored).some((x) => x.members.some((m) => m.id === "c"))).toBe(false);
  });
});
