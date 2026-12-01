import { describe, expect, it } from "vitest";
import { ProviderFetchError } from "./http";
import {
  RHYTHMVERSE_MAX_RECORDS,
  mapRhythmversePage,
  parseRhythmverseSong,
  rhythmverseAdapter,
  type RhythmVerseSongEntry,
} from "./rhythmverse";
import type { PageRequest } from "./types";

const PAGE_SIZE = rhythmverseAdapter.pageSize;
const MAX_PAGES = RHYTHMVERSE_MAX_RECORDS / PAGE_SIZE;

/** Entry n was updated n minutes after the epoch: higher n = newer */
function entry(n: number): RhythmVerseSongEntry {
  const date = new Date(n * 60_000).toISOString().slice(0, 19).replace("T", " ");
  return {
    data: { song_id: n, title: `Song ${n}`, artist: "Artist", album: "" } as RhythmVerseSongEntry["data"],
    file: {
      file_title: `Song ${n}`,
      file_artist: "Artist",
      download_page_url_full: `https://rhythmverse.co/song/${n}`,
      update_date: date,
      record_updated: date,
    } as RhythmVerseSongEntry["file"],
  };
}

/** Mimics the API: sorted by update date, and pages past the cap serve the last allowed page */
function fakeApi(total: number) {
  return (request: PageRequest) => {
    const form = new URLSearchParams(String(request.init.body));
    const order = form.get("sort[0][sort_order]");
    const asked = Number(form.get("page"));
    const page = Math.min(asked, MAX_PAGES);
    const ranks = Array.from(
      { length: Math.max(0, Math.min(PAGE_SIZE, total - (page - 1) * PAGE_SIZE)) },
      (_, i) => (page - 1) * PAGE_SIZE + i,
    );
    const songs = ranks.map((rank) => entry(order === "ASC" ? rank : total - 1 - rank));
    return {
      status: "success",
      data: {
        records: { total_available: total * 3, total_filtered: total, returned: songs.length },
        // Like the real API: echoed as a string, a number once capped
        pagination: { start: (page - 1) * PAGE_SIZE, records: String(PAGE_SIZE), page: page === asked ? String(asked) : page },
        songs,
      },
    };
  };
}

/** Walks the adapter's listing the way the runner does, page by page until the reported end */
function walk(total: number) {
  const api = fakeApi(total);
  let knownTotal: number | null = null;
  const seen: number[] = [];
  for (let page = 1; ; page++) {
    const request = rhythmverseAdapter.buildRequest(page, { knownTotal });
    const result = rhythmverseAdapter.parsePage(api(request), request);
    expect(result.issues).toEqual([]);
    seen.push(...result.items.map((item) => item.sourceUpdatedAt!.getTime() / 60_000));
    knownTotal = result.total;
    if (result.rawCount === 0 || page >= Math.ceil(result.total! / PAGE_SIZE)) break;
  }
  return seen;
}

describe("rhythmverse listing past the API cap", () => {
  it.each([500, RHYTHMVERSE_MAX_RECORDS, RHYTHMVERSE_MAX_RECORDS + 1, 41_746, 49_900])(
    "reads every one of %i entries, newest first",
    (total) => {
      const seen = walk(total);
      // The seam overlap re-reads a few newer entries; the first reads stay ordered
      const firstReads = [...new Set(seen)];
      expect(firstReads).toHaveLength(total);
      expect(firstReads.every((n, i) => i === 0 || n < firstReads[i - 1])).toBe(true);
    },
  );

  it("fails loudly once both ends together no longer cover the source", () => {
    expect(() => walk(60_000)).toThrow(/served page 250 instead of/);
  });

  it("keeps the first pages descending and reads the rest from the oldest end", () => {
    const total = 41_846; // as reported, including the seam overlap
    expect(mapRhythmversePage(1, total)).toEqual({ apiPage: 1, order: "DESC" });
    expect(mapRhythmversePage(MAX_PAGES, total)).toEqual({ apiPage: MAX_PAGES, order: "DESC" });
    expect(mapRhythmversePage(MAX_PAGES + 1, total)).toEqual({ apiPage: 169, order: "ASC" });
    expect(mapRhythmversePage(Math.ceil(total / PAGE_SIZE), total)).toEqual({ apiPage: 1, order: "ASC" });
  });

  it("asks for a deep page as is when the size is unknown", () => {
    expect(mapRhythmversePage(300, null)).toEqual({ apiPage: 300, order: "DESC" });
  });

  it("fails a page the API replaced with another one instead of saving it", () => {
    const request = rhythmverseAdapter.buildRequest(300, { knownTotal: null });
    const parse = () => rhythmverseAdapter.parsePage(fakeApi(41_746)(request), request);
    expect(parse).toThrow(ProviderFetchError);
    expect(parse).toThrow(/served page 250 instead of 300/);
  });
});

describe("parseRhythmverseSong", () => {
  it("uses the song record when the file's metadata lost its accents", () => {
    const e = entry(1);
    e.data = { ...e.data, title: "Não Deixo Não", artist: "Mano Walter", album: "Coisa de Louco EP" };
    e.file = { ...e.file, file_title: "N?o Deixo N?o", file_artist: "Mano Walter", file_album: "Coisa de Louco EP" };
    const song = parseRhythmverseSong(e);
    expect(song.name).toBe("Não Deixo Não");
    expect(song.album).toBe("Coisa de Louco EP");
  });

  it("keeps the file's own title when the record says something else", () => {
    const e = entry(2);
    e.data = { ...e.data, title: "Another Title" };
    e.file = { ...e.file, file_title: "Title?" };
    expect(parseRhythmverseSong(e).name).toBe("Title?");
  });
});
