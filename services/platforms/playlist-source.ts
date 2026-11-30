/**
 * The "playlist source" seam: one adapter per platform an account's playlists can be imported from.
 * Routes look an adapter up (`./playlist-sources.ts`) and call it; nothing outside an adapter knows how
 * Spotify, YouTube, Apple Music or Last.fm differ.
 *
 *   authState(userId, input)  → ready (with the context to call the rest) | needs_connect | needs_reauth | unavailable
 *   listPlaylists(ctx)        → playlists, including a platform's virtual ones (Last.fm loved / recent / tags)
 *   readTracks(ctx, id)       → the tracks of one playlist id (as `listPlaylists` produced it)
 *   link?                     → URL import: `parse(url)` → playlist id | null, `read(ctx, id)` → name + tracks
 *
 * `capabilities` is what the dialog needs to render a platform without knowing its name; the accounts route
 * sends it to the client.
 *
 * Failures a user can act on are thrown as `ApiError` (status + the machine code the client reads), anything
 * else bubbles up as a 500.
 */
import type { TokenOutcome } from "@/lib/services/platform-token";

/** Provider ids as stored in the `account` table (YouTube is `google`). */
export type SourceId = "spotify" | "google" | "apple" | "lastfm";

export interface ExternalTrack {
  title: string;
  artist: string;
}

export interface PlaylistSummary {
  id: string;
  name: string;
  imageUrl: string | null;
  trackCount: number;
  owner?: string;
  /** Not a real playlist the platform lists: a collection the adapter synthesises (Last.fm). */
  virtual?: boolean;
  /** Translation key of the label to show instead of `name`. */
  labelKey?: string;
  /** The user must type a value first; the playlist id sent back is `${id}:${value}`. */
  input?: "tag";
}

export interface SourceCapabilities {
  labelKey: string;
  /** How the user links this platform: OAuth sign-in, Apple's MusicKit popup, or just typing a username. */
  connect: "oauth" | "musickit" | "username";
  /** Needs the public username of the account (sent as `username`); no linked account is required. */
  needsUsername: boolean;
  /** Offers synthetic collections besides the platform's own playlists. */
  virtualPlaylists: boolean;
}

/** Everything an adapter call needs; `authState` builds it. */
export interface SourceContext {
  accessToken?: string;
  username?: string;
  /** Apple Music only: the server-signed developer token that goes with the user's music token. */
  developerToken?: string;
}

export type SourceAuth =
  | { state: "ready"; ctx: SourceContext }
  | { state: "needs_connect" }
  | { state: "needs_reauth" }
  | { state: "unavailable"; reason: string };

export interface LinkImport {
  /** Playlist id when `url` is one of this platform's playlist links, else null. */
  parse(url: string): string | null;
  /** The platform only lets a signed-in user read it (Spotify), so `authState` must be ready first. */
  needsAuth: boolean;
  /** `error` code sent when the user has to connect/authorize (only when `needsAuth`). */
  connectRequiredCode?: string;
  read(ctx: SourceContext, playlistId: string): Promise<{ name: string; tracks: ExternalTrack[] }>;
}

export interface PlaylistSource {
  id: SourceId;
  capabilities: SourceCapabilities;
  authState(userId: string, input?: { username?: string }): Promise<SourceAuth>;
  listPlaylists(ctx: SourceContext): Promise<PlaylistSummary[]>;
  readTracks(ctx: SourceContext, playlistId: string): Promise<ExternalTrack[]>;
  link?: LinkImport;
}

export type ResolveToken = (userId: string, providerId: string) => Promise<TokenOutcome>;

/** Maps a token outcome to the auth state every OAuth-style adapter reports. */
export function authFromToken(outcome: TokenOutcome): SourceAuth {
  switch (outcome.status) {
    case "ok":
      return { state: "ready", ctx: { accessToken: outcome.accessToken } };
    case "not_linked":
      return { state: "needs_connect" };
    case "missing_scopes":
    case "refresh_failed":
      return { state: "needs_reauth" };
    case "unsupported":
      return { state: "unavailable", reason: "Unsupported provider" };
  }
}

export function requireToken(ctx: SourceContext): string {
  if (!ctx.accessToken) throw new Error("Playlist source called without an access token");
  return ctx.accessToken;
}
