import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/pipeline";
import type { TokenOutcome } from "@/lib/services/platform-token";
import type { PlaylistSource } from "../playlist-source";
import { createAppleMusicSource } from "./apple";
import {
  LASTFM_VIRTUAL_PLAYLISTS,
  createLastfmSource,
  lastfmTagPlaylistId,
  parseLastfmPlaylistId,
} from "./lastfm";
import { createSpotifySource } from "./spotify";
import { createYouTubeSource } from "./youtube";

const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, "../fixtures", name), "utf8"));

/** Replaces global fetch: the first route whose substring is in the URL answers; nothing real is called. */
function stubFetch(routes: Record<string, unknown | { status: number }>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      calls.push(url);
      const key = Object.keys(routes).find((k) => url.includes(k));
      if (!key) throw new Error(`unexpected fetch ${url}`);
      const body = routes[key] as { status?: number };
      if (body && typeof body === "object" && "status" in body && Object.keys(body).length === 1) {
        return new Response("{}", { status: body.status });
      }
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const ok: TokenOutcome = { status: "ok", accessToken: "tok" };
const resolveWith = (outcome: TokenOutcome) => async () => outcome;
const ready = (s: PlaylistSource) => ({ accessToken: "tok", ...(s.id === "apple" ? { developerToken: "dev" } : {}) });

describe("authState", () => {
  it.each([
    [{ status: "ok", accessToken: "tok" }, "ready"],
    [{ status: "not_linked" }, "needs_connect"],
    [{ status: "missing_scopes" }, "needs_reauth"],
    [{ status: "refresh_failed" }, "needs_reauth"],
    [{ status: "unsupported" }, "unavailable"],
  ] as const)("spotify/youtube map %j to %s", async (outcome, state) => {
    for (const source of [
      createSpotifySource(resolveWith(outcome)),
      createYouTubeSource(resolveWith(outcome), () => undefined),
    ]) {
      expect((await source.authState("u1")).state).toBe(state);
    }
  });

  it("apple is unavailable without a developer token, even for a linked user", async () => {
    const source = createAppleMusicSource(resolveWith(ok), () => {
      throw new Error("not configured");
    });
    expect((await source.authState("u1")).state).toBe("unavailable");
  });

  it("apple hands the developer token to the context", async () => {
    const auth = await createAppleMusicSource(resolveWith(ok), () => "dev").authState("u1");
    expect(auth).toEqual({ state: "ready", ctx: { accessToken: "tok", developerToken: "dev" } });
  });

  it("lastfm needs no account, only a valid username and the API key", async () => {
    const source = createLastfmSource(() => "key");
    expect(await source.authState("u1", { username: "leo_fm" })).toEqual({ state: "ready", ctx: { username: "leo_fm" } });
    await expect(source.authState("u1")).rejects.toMatchObject({ status: 400 });
    await expect(source.authState("u1", { username: "x" })).rejects.toMatchObject({ status: 400 });
    await expect(source.authState("u1", { username: "bad name!" })).rejects.toBeInstanceOf(ApiError);
    expect((await createLastfmSource(() => undefined).authState("u1", { username: "leo_fm" })).state).toBe("unavailable");
  });
});

describe("spotify", () => {
  const source = createSpotifySource(resolveWith(ok));

  it("lists Liked Songs first, then the user's playlists", async () => {
    stubFetch({ "/me/tracks": fixture("spotify-me-tracks.json"), "/me/playlists": fixture("spotify-me-playlists.json") });
    expect(await source.listPlaylists(ready(source))).toEqual([
      { id: "liked", name: "Liked Songs", imageUrl: null, trackCount: 42 },
      { id: "5Iq6eK2IirhFfHKCyhhlOM", name: "Road trip", imageUrl: "https://img.example/rt.jpg", trackCount: 2, owner: "Leo" },
      { id: "0aaaaaaaaaaaaaaaaaaaaa", name: "No cover", imageUrl: null, trackCount: 0, owner: "Ana" },
    ]);
  });

  it("reads playlist tracks (first artist, local files skipped) and liked songs", async () => {
    stubFetch({ "/playlists/": fixture("spotify-playlist-items.json"), "/me/tracks": fixture("spotify-me-tracks.json") });
    expect(await source.readTracks(ready(source), "5Iq6eK2IirhFfHKCyhhlOM")).toEqual([
      { title: "Song A", artist: "Artist A" },
      { title: "Song B", artist: "Artist B" },
    ]);
    expect(await source.readTracks(ready(source), "liked")).toEqual([{ title: "Liked One", artist: "Liker" }]);
  });

  it("parses share links and URIs, nothing else", () => {
    const parse = source.link!.parse;
    expect(parse("https://open.spotify.com/playlist/5Iq6eK2IirhFfHKCyhhlOM?si=abc")).toBe("5Iq6eK2IirhFfHKCyhhlOM");
    expect(parse("https://open.spotify.com/intl-pt/playlist/5Iq6eK2IirhFfHKCyhhlOM")).toBe("5Iq6eK2IirhFfHKCyhhlOM");
    expect(parse("spotify:playlist:5Iq6eK2IirhFfHKCyhhlOM")).toBe("5Iq6eK2IirhFfHKCyhhlOM");
    expect(parse("https://open.spotify.com/album/5Iq6eK2IirhFfHKCyhhlOM")).toBeNull();
    expect(parse("https://www.youtube.com/playlist?list=PL1")).toBeNull();
  });

  it("reads a link with the user's own token, name and tracks together", async () => {
    const calls = stubFetch({
      "fields=name": { name: "Road trip" },
      "/items": fixture("spotify-playlist-items.json"),
    });
    const result = await source.link!.read(ready(source), "5Iq6eK2IirhFfHKCyhhlOM");
    expect(result.name).toBe("Road trip");
    expect(result.tracks).toHaveLength(2);
    expect(calls).toHaveLength(2);
  });

  it("explains Spotify-made mixes without calling Spotify", async () => {
    const calls = stubFetch({});
    await expect(source.link!.read(ready(source), "37i9dQZF1E8RckWHHXiWQ3")).rejects.toMatchObject({
      status: 422,
      message: "spotify_owned_playlist",
    });
    expect(calls).toEqual([]);
  });

  it("maps Spotify's 401/403/404 on a link to the codes the client reads", async () => {
    stubFetch({ "/playlists/": { status: 401 } });
    await expect(source.link!.read(ready(source), "5Iq6eK2IirhFfHKCyhhlOM")).rejects.toMatchObject({
      status: 401,
      message: "spotify_connect_required",
    });
    stubFetch({ "/playlists/": { status: 404 } });
    await expect(source.link!.read(ready(source), "5Iq6eK2IirhFfHKCyhhlOM")).rejects.toMatchObject({
      status: 403,
      message: "spotify_playlist_unavailable",
    });
  });
});

describe("youtube", () => {
  const source = createYouTubeSource(resolveWith(ok), () => "api-key");

  it("maps playlists and tracks (topic suffix stripped, deleted videos skipped)", async () => {
    stubFetch({ "/playlistItems": fixture("youtube-playlist-items.json"), "/playlists": fixture("youtube-playlists.json") });
    expect(await source.listPlaylists(ready(source))).toEqual([
      { id: "PL1", name: "Mix", imageUrl: "https://img.example/d.jpg", trackCount: 3 },
    ]);
    expect(await source.readTracks(ready(source), "PL1")).toEqual([
      { title: "Track 1", artist: "Band" },
      { title: "Track 2", artist: "" },
    ]);
  });

  it.each([
    ["https://www.youtube.com/playlist?list=PL123", "PL123"],
    ["https://music.youtube.com/playlist?list=OLAK5uy_abc", "OLAK5uy_abc"],
    ["https://youtube.com/watch?v=x&list=PL9", "PL9"],
    ["https://www.youtube.com/watch?v=x", null],
    ["https://evil.example/playlist?list=PL123", null],
    ["nonsense", null],
  ])("parses %s", (url, id) => expect(source.link!.parse(url)).toBe(id));

  it("reads a public link with the server API key and no user token", async () => {
    const calls = stubFetch({
      "/playlistItems": fixture("youtube-playlist-items.json"),
      "/playlists": { items: [{ snippet: { title: "Public mix" } }] },
    });
    expect(source.link!.needsAuth).toBe(false);
    const result = await source.link!.read({}, "PL123");
    expect(result.name).toBe("Public mix");
    expect(result.tracks).toHaveLength(2);
    expect(calls.every((c) => c.includes("key=api-key"))).toBe(true);
  });

  it("says not_configured without an API key", async () => {
    const bare = createYouTubeSource(resolveWith(ok), () => undefined);
    await expect(bare.link!.read({}, "PL123")).rejects.toMatchObject({ status: 500, message: "not_configured" });
  });
});

describe("apple music", () => {
  const source = createAppleMusicSource(resolveWith(ok), () => "dev");

  it("maps playlists (artwork size filled in) and tracks", async () => {
    stubFetch({ "/tracks": fixture("apple-library-playlist-tracks.json"), "/me/library/playlists?": fixture("apple-library-playlists.json") });
    expect(await source.listPlaylists(ready(source))).toEqual([
      { id: "p.abc", name: "Chill", imageUrl: "https://img.example/200x200.jpg", trackCount: 7 },
      { id: "p.def", name: "Empty", imageUrl: null, trackCount: 0 },
    ]);
    expect(await source.readTracks(ready(source), "p.abc")).toEqual([{ title: "Apple Song", artist: "Apple Artist" }]);
  });

  it("has no link import", () => expect(source.link).toBeUndefined());
});

describe("lastfm", () => {
  const source = createLastfmSource(() => "key");
  const ctx = { username: "leo_fm" };

  it("offers loved, recent and a tags collection that asks for a tag", async () => {
    const lists = await source.listPlaylists(ctx);
    expect(lists).toBe(LASTFM_VIRTUAL_PLAYLISTS);
    expect(lists.map((l) => [l.id, l.virtual, l.input])).toEqual([
      ["loved", true, undefined],
      ["recent", true, undefined],
      ["tags", true, "tag"],
    ]);
  });

  it("round-trips virtual playlist ids", () => {
    expect(parseLastfmPlaylistId("loved")).toEqual({ kind: "loved" });
    expect(parseLastfmPlaylistId("recent")).toEqual({ kind: "recent" });
    expect(parseLastfmPlaylistId(lastfmTagPlaylistId("post:rock"))).toEqual({ kind: "tag", tag: "post:rock" });
    expect(parseLastfmPlaylistId("tags")).toBeNull(); // the bare collection can't be read
    expect(parseLastfmPlaylistId("tags:")).toBeNull();
    expect(parseLastfmPlaylistId("other")).toBeNull();
  });

  it("reads loved tracks and a personal tag from the API", async () => {
    stubFetch({ "user.getLovedTracks": fixture("lastfm-loved.json"), "user.getPersonalTags": fixture("lastfm-tag.json") });
    expect(await source.readTracks(ctx, "loved")).toEqual([{ title: "Loved Song", artist: "Loved Artist" }]);
    expect(await source.readTracks(ctx, lastfmTagPlaylistId("rock"))).toEqual([{ title: "Tagged", artist: "Tagger" }]);
  });

  it("rejects an unknown playlist id before calling Last.fm", async () => {
    const calls = stubFetch({});
    await expect(source.readTracks(ctx, "nope")).rejects.toMatchObject({ status: 400 });
    expect(calls).toEqual([]);
  });
});
