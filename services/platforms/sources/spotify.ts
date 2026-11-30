import { ApiError } from "@/lib/api/pipeline";
import {
  SpotifyApiError,
  getLikedTracks,
  getLikedTracksCount,
  getPlaylistName,
  getPlaylistTracks,
  getUserPlaylists,
  isSpotifyOwnedPlaylistId,
  parseSpotifyPlaylistId,
} from "../spotify-user";
import {
  authFromToken,
  requireToken,
  type PlaylistSource,
  type ResolveToken,
} from "../playlist-source";

export function createSpotifySource(resolve: ResolveToken): PlaylistSource {
  return {
    id: "spotify",
    capabilities: {
      labelKey: "import.spotify",
      connect: "oauth",
      needsUsername: false,
      virtualPlaylists: false,
    },
    async authState(userId) {
      return authFromToken(await resolve(userId, "spotify"));
    },
    async listPlaylists(ctx) {
      const token = requireToken(ctx);
      const [likedCount, playlists] = await Promise.all([
        getLikedTracksCount(token),
        getUserPlaylists(token),
      ]);
      return [{ id: "liked", name: "Liked Songs", imageUrl: null, trackCount: likedCount }, ...playlists];
    },
    async readTracks(ctx, playlistId) {
      const token = requireToken(ctx);
      const tracks = playlistId === "liked" ? await getLikedTracks(token) : await getPlaylistTracks(token, playlistId);
      return tracks.map((t) => ({ title: t.title, artist: t.artist }));
    },
    link: {
      parse: parseSpotifyPlaylistId,
      // Spotify only lets a signed-in user read playlists they own or collaborate on, with their own token.
      needsAuth: true,
      connectRequiredCode: "spotify_connect_required",
      async read(ctx, playlistId) {
        // Spotify-made mixes are never readable by this app: say why up front.
        if (isSpotifyOwnedPlaylistId(playlistId)) throw new ApiError(422, "spotify_owned_playlist");
        const token = requireToken(ctx);
        try {
          const [name, tracks] = await Promise.all([
            getPlaylistName(token, playlistId),
            getPlaylistTracks(token, playlistId),
          ]);
          return { name, tracks: tracks.map((t) => ({ title: t.title, artist: t.artist })) };
        } catch (error) {
          if (error instanceof SpotifyApiError) {
            if (error.status === 401) throw new ApiError(401, "spotify_connect_required");
            if (error.status === 403 || error.status === 404) throw new ApiError(403, "spotify_playlist_unavailable");
          }
          throw error;
        }
      },
    },
  };
}
