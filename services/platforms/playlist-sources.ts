/** Registry of the playlist sources, wired to the real token store and env. See `./playlist-source.ts`. */
import { ApiError } from "@/lib/api/pipeline";
import { generateAppleMusicDeveloperToken, resolveAccessToken } from "@/lib/services/platform-auth";
import type { PlaylistSource, SourceContext, SourceId } from "./playlist-source";
import { createAppleMusicSource } from "./sources/apple";
import { createLastfmSource } from "./sources/lastfm";
import { createSpotifySource } from "./sources/spotify";
import { createYouTubeSource } from "./sources/youtube";

export const SOURCE_IDS = ["spotify", "google", "apple", "lastfm"] as const satisfies readonly SourceId[];

const sources: Record<SourceId, PlaylistSource> = {
  spotify: createSpotifySource(resolveAccessToken),
  google: createYouTubeSource(resolveAccessToken, () => process.env.YOUTUBE_API_KEY),
  apple: createAppleMusicSource(resolveAccessToken, generateAppleMusicDeveloperToken),
  lastfm: createLastfmSource(() => process.env.LASTFM_API_KEY),
};

export function getPlaylistSource(id: SourceId): PlaylistSource {
  return sources[id];
}

/** The source whose playlist link `url` is, with the playlist id it points to. */
export function findLinkSource(url: string): { source: PlaylistSource; playlistId: string } | null {
  for (const source of Object.values(sources)) {
    const playlistId = source.link?.parse(url);
    if (playlistId) return { source, playlistId };
  }
  return null;
}

/**
 * Auth for routes that read the user's own playlists: a usable context or the error the client reads
 * (401 `reauth_required` when the user has to connect/authorize again, 503 when the server can't serve it).
 */
export async function requireSourceContext(
  source: PlaylistSource,
  userId: string,
  input?: { username?: string },
): Promise<SourceContext> {
  const auth = await source.authState(userId, input);
  if (auth.state === "ready") return auth.ctx;
  if (auth.state === "unavailable") throw new ApiError(503, auth.reason);
  throw new ApiError(401, "reauth_required", { provider: source.id });
}
