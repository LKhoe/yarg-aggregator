import { describe, expect, it } from "vitest";
import { matchesAccept, splitByAccept } from "./file-accept";

const f = (name: string, type = "") => ({ name, type });

describe("matchesAccept", () => {
  it("takes anything when accept is empty", () => {
    expect(matchesAccept(f("x.zip"), undefined)).toBe(true);
    expect(matchesAccept(f("x.zip"), " ")).toBe(true);
  });

  it("matches extensions case-insensitively, even without a MIME type", () => {
    expect(matchesAccept(f("songcache.bin"), ".bin,.cache")).toBe(true);
    expect(matchesAccept(f("SONGCACHE.BIN"), ".bin,.cache")).toBe(true);
    expect(matchesAccept(f("scores.db"), ".db,application/x-sqlite3")).toBe(true);
    expect(matchesAccept(f("scores.db.txt", "text/plain"), ".db,application/x-sqlite3")).toBe(false);
    expect(matchesAccept(f(".bin"), ".bin")).toBe(false);
  });

  it("matches wildcard and exact MIME types", () => {
    expect(matchesAccept(f("clip.mov", "video/quicktime"), "video/*,image/*")).toBe(true);
    expect(matchesAccept(f("photo.jpg", "image/jpeg"), "video/*,image/*")).toBe(true);
    expect(matchesAccept(f("notes.pdf", "application/pdf"), "video/*,image/*")).toBe(false);
    expect(matchesAccept(f("data", "application/x-sqlite3"), ".db,application/x-sqlite3")).toBe(true);
  });

  it("refuses a MIME-only filter when the browser gives no type", () => {
    expect(matchesAccept(f("clip.mkv", ""), "video/*")).toBe(false);
  });
});

describe("splitByAccept", () => {
  const files = [f("a.mp4", "video/mp4"), f("b.txt", "text/plain"), f("c.jpg", "image/jpeg")];

  it("keeps every accepted file when multiple", () => {
    const r = splitByAccept(files, "video/*,image/*", true);
    expect(r.accepted.map((x) => x.name)).toEqual(["a.mp4", "c.jpg"]);
    expect(r.rejected.map((x) => x.name)).toEqual(["b.txt"]);
    expect(r.extra).toEqual([]);
  });

  it("keeps only the first accepted file when single", () => {
    const r = splitByAccept(files, "video/*,image/*", false);
    expect(r.accepted.map((x) => x.name)).toEqual(["a.mp4"]);
    expect(r.extra.map((x) => x.name)).toEqual(["c.jpg"]);
    expect(r.rejected.map((x) => x.name)).toEqual(["b.txt"]);
  });
});
