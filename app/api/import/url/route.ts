import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/middleware/auth";
import {
  SpotifyApiError,
  getPlaylistName as getSpotifyPlaylistName,
  getPlaylistTracks as getSpotifyPlaylistTracks,
  isSpotifyOwnedPlaylistId,
  parseSpotifyPlaylistId,
} from "@/services/platforms/spotify-user";
import {
  getLinkedAccount,
  getValidAccessToken,
  hasRequiredScopes,
} from "@/lib/services/platform-auth";
import { getPublicPlaylistTracks as getYouTubeTracks } from "@/services/platforms/youtube-public";
import { PlaylistMatcherService } from "@/lib/services/playlist-matcher";
import { importUrlRateLimit } from "@/lib/services/rate-limit";

function detectPlatform(url: string): "spotify" | "youtube" | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "open.spotify.com") return "spotify";
    if (
      parsed.hostname === "music.youtube.com" ||
      parsed.hostname === "www.youtube.com" ||
      parsed.hostname === "youtube.com"
    ) {
      return "youtube";
    }
  } catch {
    // Invalid URL
  }
  return null;
}

export async function POST(request: NextRequest) {
  const authUser = await getAuthenticatedUser(request);
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = await importUrlRateLimit(authUser.id);
  if (rl.blocked) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      {
        status: 429,
        headers: rl.retryAfter ? { "Retry-After": String(rl.retryAfter) } : undefined,
      },
    );
  }

  try {
    const body = await request.json();
    const { url } = body as { url?: string };

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "Missing url" }, { status: 400 });
    }

    const platform = detectPlatform(url);
    if (!platform) {
      return NextResponse.json({ error: "invalid_url" }, { status: 400 });
    }

    let tracks: { title: string; artist: string }[];
    let playlistName: string;

    if (platform === "spotify") {
      const playlistId = parseSpotifyPlaylistId(url);
      if (!playlistId) {
        return NextResponse.json({ error: "invalid_url" }, { status: 400 });
      }
      // Spotify-made mixes are never readable by this app: say why up front.
      if (isSpotifyOwnedPlaylistId(playlistId)) {
        return NextResponse.json({ error: "spotify_owned_playlist" }, { status: 422 });
      }
      // Spotify only lets a signed-in user read playlists they own or collaborate on.
      const linked = await getLinkedAccount(authUser.id, "spotify");
      const accessToken =
        linked && hasRequiredScopes(linked.scope, "spotify")
          ? await getValidAccessToken(authUser.id, "spotify")
          : null;
      if (!accessToken) {
        return NextResponse.json({ error: "spotify_connect_required" }, { status: 401 });
      }
      try {
        const [name, spotifyTracks] = await Promise.all([
          getSpotifyPlaylistName(accessToken, playlistId),
          getSpotifyPlaylistTracks(accessToken, playlistId),
        ]);
        playlistName = name;
        tracks = spotifyTracks.map((t) => ({ title: t.title, artist: t.artist }));
      } catch (error) {
        if (error instanceof SpotifyApiError) {
          if (error.status === 401) {
            return NextResponse.json({ error: "spotify_connect_required" }, { status: 401 });
          }
          if (error.status === 403 || error.status === 404) {
            return NextResponse.json({ error: "spotify_playlist_unavailable" }, { status: 403 });
          }
        }
        throw error;
      }
    } else {
      const apiKey = process.env.YOUTUBE_API_KEY;
      if (!apiKey) {
        return NextResponse.json({ error: "not_configured" }, { status: 500 });
      }
      const result = await getYouTubeTracks(url, apiKey);
      tracks = result.tracks;
      playlistName = result.playlistName;
    }

    // Validate it looks like a playlist URL (has an ID)
    if (tracks === undefined) {
      return NextResponse.json({ error: "invalid_url" }, { status: 400 });
    }

    const results = await PlaylistMatcherService.matchTracks(tracks);

    const matched = results.filter((r) => r.match !== null);
    const unmatched = results.filter((r) => r.match === null);

    return NextResponse.json({
      results,
      matchedCount: matched.length,
      unmatchedCount: unmatched.length,
      totalCount: results.length,
      playlistName,
    });
  } catch (error) {
    console.error("Error importing from URL:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("Invalid")) {
      return NextResponse.json({ error: "invalid_url" }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to import playlist" }, { status: 500 });
  }
}
