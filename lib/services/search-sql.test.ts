import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { song } from "@/lib/db/schema";
import { trigramMatch, trigramScore } from "./search-sql";

const dialect = new PgDialect();
const render = (fragment: ReturnType<typeof sql>) => dialect.sqlToQuery(fragment);
const squash = (text: string) => text.replace(/\s+/g, " ").trim();

describe("trigramMatch", () => {
  it("matches the whole text or a run of words inside it, through the index operators", () => {
    const { sql: text, params } = render(trigramMatch(sql.raw("s.title"), "Flower In A Hurricane"));
    expect(squash(text)).toBe("(s.title % $1 OR $2 <% s.title)");
    expect(params).toEqual(["Flower In A Hurricane", "Flower In A Hurricane"]);
  });

  it("never inlines the query", () => {
    const hostile = "x'; DROP TABLE song; --";
    const { sql: text, params } = render(trigramMatch(sql.raw("a.name"), hostile));
    expect(text).not.toContain(hostile);
    expect(params).toEqual([hostile, hostile]);
  });
});

describe("trigramScore", () => {
  it("takes the better of whole-text similarity and word similarity with a short-text tiebreak", () => {
    const { sql: text, params } = render(trigramScore(song.title, "Hurricane"));
    expect(squash(text)).toBe(
      'GREATEST( similarity("song"."title", $1), word_similarity($2, "song"."title") * 0.9 + similarity("song"."title", $3) * 0.1 )',
    );
    expect(params).toEqual(["Hurricane", "Hurricane", "Hurricane"]);
  });
});
