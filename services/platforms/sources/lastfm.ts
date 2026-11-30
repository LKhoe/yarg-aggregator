import { ApiError } from "@/lib/api/pipeline";
import { getLovedTracks, getPersonalTagTracks, getRecentTracks } from "../lastfm-user";
import type { PlaylistSource, PlaylistSummary } from "../playlist-source";

/**
 * Last.fm has no playlists: the adapter offers three virtual collections. Their ids are the contract with
 * the client: `loved`, `recent`, and `tags` (needs a tag, sent back as `tags:<tag>`).
 */
const TAGS_PREFIX = "tags:";

export const LASTFM_VIRTUAL_PLAYLISTS: PlaylistSummary[] = [
  { id: "loved", name: "Loved Tracks", labelKey: "import.lovedTracks", imageUrl: null, trackCount: 0, virtual: true },
  { id: "recent", name: "Recent Tracks", labelKey: "import.recentTracks", imageUrl: null, trackCount: 0, virtual: true },
  {
    id: "tags",
    name: "Personal Tags",
    labelKey: "import.personalTags",
    imageUrl: null,
    trackCount: 0,
    virtual: true,
    input: "tag",
  },
];

export type LastfmPlaylistRef = { kind: "loved" } | { kind: "recent" } | { kind: "tag"; tag: string };

export function lastfmTagPlaylistId(tag: string): string {
  return `${TAGS_PREFIX}${tag}`;
}

export function parseLastfmPlaylistId(id: string): LastfmPlaylistRef | null {
  if (id === "loved") return { kind: "loved" };
  if (id === "recent") return { kind: "recent" };
  if (id.startsWith(TAGS_PREFIX) && id.length > TAGS_PREFIX.length) {
    return { kind: "tag", tag: id.slice(TAGS_PREFIX.length) };
  }
  return null;
}

export function isValidLastfmUsername(username: unknown): username is string {
  return typeof username === "string" && username.length >= 2 && username.length <= 15 && /^[a-zA-Z0-9_-]+$/.test(username);
}

export function createLastfmSource(getApiKey: () => string | undefined): PlaylistSource {
  return {
    id: "lastfm",
    capabilities: {
      labelKey: "import.lastfm",
      connect: "username",
      needsUsername: true,
      virtualPlaylists: true,
    },
    // Public data: no linked account or OAuth token, just a username.
    async authState(_userId, input) {
      if (!input?.username) throw new ApiError(400, "Missing username");
      if (!isValidLastfmUsername(input.username)) throw new ApiError(400, "Invalid username");
      if (!getApiKey()) return { state: "unavailable", reason: "Last.fm not configured" };
      return { state: "ready", ctx: { username: input.username } };
    },
    async listPlaylists() {
      return LASTFM_VIRTUAL_PLAYLISTS;
    },
    async readTracks(ctx, playlistId) {
      const ref = parseLastfmPlaylistId(playlistId);
      if (!ref) throw new ApiError(400, "Invalid playlistId for lastfm");
      const apiKey = getApiKey();
      if (!apiKey || !ctx.username) throw new Error("Last.fm source called without key or username");
      if (ref.kind === "loved") return getLovedTracks(apiKey, ctx.username);
      if (ref.kind === "recent") return getRecentTracks(apiKey, ctx.username);
      return getPersonalTagTracks(apiKey, ctx.username, ref.tag);
    },
  };
}
