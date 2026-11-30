import { getPlaylistTracks, getUserPlaylists } from "../apple-music-user";
import { authFromToken, requireToken, type PlaylistSource, type ResolveToken } from "../playlist-source";

/** `developerToken` throws when Apple Music is not configured on this server. */
export function createAppleMusicSource(resolve: ResolveToken, developerToken: () => string): PlaylistSource {
  return {
    id: "apple",
    capabilities: {
      labelKey: "import.appleMusic",
      connect: "musickit",
      needsUsername: false,
      virtualPlaylists: false,
    },
    async authState(userId) {
      let dev: string;
      try {
        dev = developerToken();
      } catch {
        return { state: "unavailable", reason: "Apple Music is not configured on this server" };
      }
      const auth = authFromToken(await resolve(userId, "apple"));
      return auth.state === "ready" ? { state: "ready", ctx: { ...auth.ctx, developerToken: dev } } : auth;
    },
    listPlaylists: (ctx) => getUserPlaylists(ctx.developerToken!, requireToken(ctx)),
    readTracks: (ctx, playlistId) => getPlaylistTracks(ctx.developerToken!, requireToken(ctx), playlistId),
  };
}
