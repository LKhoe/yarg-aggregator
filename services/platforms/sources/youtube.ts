import { ApiError } from "@/lib/api/pipeline";
import { getPlaylistItems, getUserPlaylists } from "../youtube-user";
import { getPublicPlaylistTracks, parseYouTubePlaylistId } from "../youtube-public";
import { authFromToken, requireToken, type PlaylistSource, type ResolveToken } from "../playlist-source";

export function createYouTubeSource(resolve: ResolveToken, getApiKey: () => string | undefined): PlaylistSource {
  return {
    id: "google",
    capabilities: {
      labelKey: "import.youtube",
      connect: "oauth",
      needsUsername: false,
      virtualPlaylists: false,
    },
    async authState(userId) {
      return authFromToken(await resolve(userId, "google"));
    },
    listPlaylists: (ctx) => getUserPlaylists(requireToken(ctx)),
    readTracks: (ctx, playlistId) => getPlaylistItems(requireToken(ctx), playlistId),
    link: {
      parse: parseYouTubePlaylistId,
      // Public playlists are read with the server's API key.
      needsAuth: false,
      async read(_ctx, playlistId) {
        const apiKey = getApiKey();
        if (!apiKey) throw new ApiError(500, "not_configured");
        const { tracks, playlistName } = await getPublicPlaylistTracks(
          `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
          apiKey,
        );
        return { name: playlistName, tracks };
      },
    },
  };
}
