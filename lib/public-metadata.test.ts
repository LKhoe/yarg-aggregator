import { describe, expect, it } from "vitest";
import {
  buildGenericMetadata,
  buildListMetadata,
  buildProfileMetadata,
  getMetadataBase,
  isValidSlugParam,
  isValidUsernameParam,
  safeImageUrl,
} from "./public-metadata";

describe("param validation", () => {
  it("accepts display-name shaped usernames only", () => {
    expect(isValidUsernameParam("Leo_1-x")).toBe(true);
    for (const v of ["a", "x".repeat(31), "a b", "a%20b", "a/b", "../x", "é", "", undefined])
      expect(isValidUsernameParam(v)).toBe(false);
  });

  it("accepts generated slugs only", () => {
    expect(isValidSlugParam("my-list-2")).toBe(true);
    for (const v of ["", "My-List", "a_b", "x".repeat(65), "a/b", "a b", null])
      expect(isValidSlugParam(v)).toBe(false);
  });
});

describe("safeImageUrl", () => {
  it("allows https only", () => {
    expect(safeImageUrl("https://x.test/a.png")).toBe("https://x.test/a.png");
    expect(safeImageUrl("http://x.test/a.png")).toBeNull();
    expect(safeImageUrl("javascript:alert(1)")).toBeNull();
    expect(safeImageUrl(null)).toBeNull();
  });
});

describe("getMetadataBase", () => {
  it("parses http(s) URLs and ignores the rest", () => {
    expect(getMetadataBase("https://yarg.example")?.href).toBe("https://yarg.example/");
    expect(getMetadataBase(undefined)).toBeUndefined();
    expect(getMetadataBase("nope")).toBeUndefined();
    expect(getMetadataBase("ftp://x.test")).toBeUndefined();
  });
});

describe("metadata builders", () => {
  const strings = { title: "T", description: "D" };

  it("profile uses the avatar and a large card", () => {
    const m = buildProfileMetadata(
      { displayName: "leo", avatarUrl: "https://a.test/a.png", publicListCount: 2 },
      strings,
      "/u/leo",
    );
    expect(m.openGraph?.images).toEqual([{ url: "https://a.test/a.png" }]);
    expect(m.twitter).toMatchObject({ card: "summary_large_image", title: "T" });
  });

  it("profile falls back to the app icon for a non-https avatar", () => {
    const m = buildProfileMetadata(
      { displayName: "leo", avatarUrl: "http://a.test/a.png", publicListCount: 0 },
      strings,
      "/u/leo",
    );
    expect(m.openGraph?.images).toEqual([{ url: "/icons/icon-512.png" }]);
    expect(m.twitter).toMatchObject({ card: "summary" });
  });

  it("list prefers the cover, then the owner avatar", () => {
    const base = { name: "L", ownerDisplayName: "leo", songCount: 3, ownerAvatarUrl: "https://a.test/a.png" };
    expect(buildListMetadata({ ...base, coverUrl: "https://c.test/c.png" }, strings, "/p").openGraph?.images).toEqual([
      { url: "https://c.test/c.png" },
    ]);
    expect(buildListMetadata({ ...base, coverUrl: null }, strings, "/p").openGraph?.images).toEqual([
      { url: "https://a.test/a.png" },
    ]);
  });

  it("clips very long titles", () => {
    const m = buildListMetadata(
      { name: "L", ownerDisplayName: "o", songCount: 0, coverUrl: null, ownerAvatarUrl: null },
      { title: "x".repeat(200), description: "D" },
      "/p",
    );
    expect((m.title as string).length).toBeLessThanOrEqual(80);
  });

  it("generic metadata carries no data and is noindex", () => {
    const m = buildGenericMetadata("Not found", "Nope");
    expect(m.robots).toEqual({ index: false, follow: false });
    expect(JSON.stringify(m)).not.toMatch(/leo/);
    expect(m.openGraph?.images).toEqual([{ url: "/icons/icon-512.png" }]);
  });
});
