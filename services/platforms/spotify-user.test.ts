import { describe, expect, it } from "vitest";
import { isSpotifyOwnedPlaylistId, parseSpotifyPlaylistId } from "./spotify-user";

describe("parseSpotifyPlaylistId", () => {
  it("reads share links with or without query and intl segment", () => {
    expect(
      parseSpotifyPlaylistId("https://open.spotify.com/playlist/5Iq6eK2IirhFfHKCyhhlOM?si=e31178bfbd764ba7"),
    ).toBe("5Iq6eK2IirhFfHKCyhhlOM");
    expect(parseSpotifyPlaylistId("  https://open.spotify.com/intl-pt/playlist/5Iq6eK2IirhFfHKCyhhlOM/ ")).toBe(
      "5Iq6eK2IirhFfHKCyhhlOM",
    );
    expect(parseSpotifyPlaylistId("spotify:playlist:37i9dQZF1E8RckWHHXiWQ3")).toBe("37i9dQZF1E8RckWHHXiWQ3");
  });

  it("rejects other hosts, paths and malformed ids", () => {
    expect(parseSpotifyPlaylistId("https://evil.example/open.spotify.com/playlist/5Iq6eK2IirhFfHKCyhhlOM")).toBeNull();
    expect(parseSpotifyPlaylistId("http://open.spotify.com/playlist/5Iq6eK2IirhFfHKCyhhlOM")).toBeNull();
    expect(parseSpotifyPlaylistId("https://open.spotify.com/album/5Iq6eK2IirhFfHKCyhhlOM")).toBeNull();
    expect(parseSpotifyPlaylistId("https://open.spotify.com/playlist/../me")).toBeNull();
    expect(parseSpotifyPlaylistId("https://open.spotify.com/playlist/short")).toBeNull();
    expect(parseSpotifyPlaylistId("not a url")).toBeNull();
  });
});

describe("isSpotifyOwnedPlaylistId", () => {
  it("flags Spotify-made mixes and editorial playlists", () => {
    expect(isSpotifyOwnedPlaylistId("37i9dQZF1E8RckWHHXiWQ3")).toBe(true);
    expect(isSpotifyOwnedPlaylistId("37i9dQZF1DXcBWIGoYBM5M")).toBe(true);
    expect(isSpotifyOwnedPlaylistId("5Iq6eK2IirhFfHKCyhhlOM")).toBe(false);
  });
});
