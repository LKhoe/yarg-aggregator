const SPOTIFY_API = "https://api.spotify.com/v1";
const FETCH_TIMEOUT_MS = 15_000;

export interface SpotifyPlaylist {
  id: string;
  name: string;
  imageUrl: string | null;
  trackCount: number;
  owner: string;
}

export interface SpotifyTrackInfo {
  title: string;
  artist: string;
  album: string;
}

interface SpotifyPaginatedResponse<T> {
  items: T[];
  next: string | null;
  total: number;
}

interface SpotifyPlaylistRaw {
  id: string;
  name: string;
  images: { url: string }[];
  items: { total: number };
  owner: { display_name: string };
}

interface SpotifyPlaylistTrackRaw {
  item: {
    name: string;
    artists: { name: string }[];
    album: { name: string };
  } | null;
}

interface SpotifySavedTrackRaw {
  track: {
    name: string;
    artists: { name: string }[];
    album: { name: string };
  } | null;
}

export class SpotifyApiError extends Error {
  constructor(readonly status: number) {
    super(`Spotify API error: ${status}`);
    this.name = "SpotifyApiError";
  }
}

/**
 * Playlists Spotify itself makes (Daily Mix, radios, "This Is", editorial) use
 * ids starting with this prefix. The Web API returns 404 for them to apps in
 * Development Mode, even with the user's own token.
 */
const SPOTIFY_OWNED_PREFIX = "37i9dQZF";

export function isSpotifyOwnedPlaylistId(playlistId: string): boolean {
  return playlistId.startsWith(SPOTIFY_OWNED_PREFIX);
}

/**
 * Extracts the playlist id from an open.spotify.com link (with or without an
 * `intl-xx/` segment) or a `spotify:playlist:` URI. Returns null otherwise.
 */
export function parseSpotifyPlaylistId(input: string): string | null {
  const trimmed = input.trim();
  const uri = trimmed.match(/^spotify:playlist:([A-Za-z0-9]{22})$/);
  if (uri) return uri[1];
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" || url.hostname !== "open.spotify.com") return null;
    const match = url.pathname.match(/^\/(?:intl-[A-Za-z-]+\/)?playlist\/([A-Za-z0-9]{22})\/?$/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function fetchWithAuth<T>(url: string, accessToken: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new SpotifyApiError(response.status);
  }
  return response.json() as Promise<T>;
}

export async function getUserPlaylists(
  accessToken: string,
): Promise<SpotifyPlaylist[]> {
  const playlists: SpotifyPlaylist[] = [];
  let nextUrl: string | null = `${SPOTIFY_API}/me/playlists?limit=50`;

  while (nextUrl) {
    const data: SpotifyPaginatedResponse<SpotifyPlaylistRaw> =
      await fetchWithAuth(nextUrl, accessToken);

    for (const item of data.items) {
      playlists.push({
        id: item.id,
        name: item.name,
        imageUrl: item.images?.[0]?.url ?? null,
        trackCount: item.items.total,
        owner: item.owner.display_name,
      });
    }

    nextUrl = data.next;
  }

  return playlists;
}

export async function getPlaylistTracks(
  accessToken: string,
  playlistId: string,
): Promise<SpotifyTrackInfo[]> {
  const tracks: SpotifyTrackInfo[] = [];
  let nextUrl: string | null =
    `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}/items?limit=100&fields=items(item(name, artists(name), album(name)))`;

  while (nextUrl) {
    const data: SpotifyPaginatedResponse<SpotifyPlaylistTrackRaw> =
      await fetchWithAuth(nextUrl, accessToken);

    for (const item of data.items) {
      // Skip null tracks (local files)
      if (!item.item) continue;
      tracks.push({
        title: item.item.name,
        artist: item.item.artists[0].name,
        // Test the strategy bellow, to check which one is better on the matching
        // artist: item.item.artists.map((a) => a.name).join(", "),
        album: item.item.album.name,
      });
    }

    nextUrl = data.next;
  }

  return tracks;
}

/** Name of a playlist the user can read (Spotify returns 403/404 otherwise). */
export async function getPlaylistName(
  accessToken: string,
  playlistId: string,
): Promise<string> {
  const data = await fetchWithAuth<{ name: string }>(
    `${SPOTIFY_API}/playlists/${encodeURIComponent(playlistId)}?fields=name`,
    accessToken,
  );
  return data.name;
}

export async function getLikedTracksCount(
  accessToken: string,
): Promise<number> {
  const data: SpotifyPaginatedResponse<SpotifySavedTrackRaw> =
    await fetchWithAuth(`${SPOTIFY_API}/me/tracks?limit=1`, accessToken);
  return data.total;
}

export async function getLikedTracks(
  accessToken: string,
): Promise<SpotifyTrackInfo[]> {
  const tracks: SpotifyTrackInfo[] = [];
  let nextUrl: string | null = `${SPOTIFY_API}/me/tracks?limit=50`;

  while (nextUrl) {
    const data: SpotifyPaginatedResponse<SpotifySavedTrackRaw> =
      await fetchWithAuth(nextUrl, accessToken);

    for (const item of data.items) {
      if (!item.track) continue;
      tracks.push({
        title: item.track.name,
        artist: item.track.artists[0].name,
        album: item.track.album.name,
      });
    }

    nextUrl = data.next;
  }

  return tracks;
}
