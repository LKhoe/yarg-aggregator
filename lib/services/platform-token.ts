/**
 * Access-token resolution for a linked platform account, free of any database import so it can be
 * tested with fakes. `lib/services/platform-auth.ts` wires it to the `account` table.
 */

export const REQUIRED_SCOPES: Record<string, string[]> = {
  google: ["https://www.googleapis.com/auth/youtube.readonly"],
  spotify: ["playlist-read-private", "playlist-read-collaborative", "user-library-read"],
  apple: [], // No OAuth scopes — just needs a stored music user token
  lastfm: [], // No OAuth scopes — session key stored in accessToken
};

export const TOKEN_ENDPOINTS: Record<string, string> = {
  google: "https://oauth2.googleapis.com/token",
  spotify: "https://accounts.spotify.com/api/token",
};

export function hasRequiredScopes(accountScope: string | null, providerId: string): boolean {
  const required = REQUIRED_SCOPES[providerId];
  if (!required) return false;
  if (required.length === 0) return true;
  if (!accountScope) return false;
  // Better Auth stores scopes as comma-separated
  const granted = accountScope.split(",");
  return required.every((scope) => granted.includes(scope));
}

/** Why a token is (not) usable. `ok` carries it; every other status says what the user must do. */
export type TokenOutcome =
  | { status: "ok"; accessToken: string }
  /** No linked account (or no token stored): connect it. */
  | { status: "not_linked" }
  /** Linked, but the granted scopes are not enough: authorize again. */
  | { status: "missing_scopes" }
  /** Expired and the refresh was refused, failed or impossible: authorize again. */
  | { status: "refresh_failed" }
  /** The provider is not one we know (or has no credentials configured). */
  | { status: "unsupported" };

export interface TokenAccount {
  id: string;
  accessToken: string | null;
  refreshToken: string | null;
  accessTokenExpiresAt: Date | null;
  scope: string | null;
}

export interface TokenDeps {
  fetch: typeof fetch;
  now: () => number;
  credentials: (providerId: string) => { clientId: string; clientSecret: string } | null;
  saveRefreshed: (
    accountId: string,
    fields: { accessToken: string; accessTokenExpiresAt: Date; refreshToken?: string },
  ) => Promise<void>;
}

const EXPIRY_BUFFER_MS = 5 * 60 * 1000;

export async function resolveToken(
  acc: TokenAccount | null,
  providerId: string,
  deps: TokenDeps,
): Promise<TokenOutcome> {
  if (!(providerId in REQUIRED_SCOPES)) return { status: "unsupported" };
  if (!acc || !acc.accessToken) return { status: "not_linked" };
  if (!hasRequiredScopes(acc.scope, providerId)) return { status: "missing_scopes" };

  // No expiry set — the token doesn't expire (e.g. Last.fm session keys)
  if (!acc.accessTokenExpiresAt) return { status: "ok", accessToken: acc.accessToken };
  if (acc.accessTokenExpiresAt.getTime() - EXPIRY_BUFFER_MS > deps.now()) {
    return { status: "ok", accessToken: acc.accessToken };
  }

  // Expired: refresh
  const endpoint = TOKEN_ENDPOINTS[providerId];
  const creds = deps.credentials(providerId);
  if (!acc.refreshToken || !endpoint || !creds) return { status: "refresh_failed" };

  try {
    const response = await deps.fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: acc.refreshToken,
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
      }),
    });
    if (!response.ok) return { status: "refresh_failed" };

    const data = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
    };
    if (!data.access_token || typeof data.expires_in !== "number") return { status: "refresh_failed" };

    await deps.saveRefreshed(acc.id, {
      accessToken: data.access_token,
      accessTokenExpiresAt: new Date(deps.now() + data.expires_in * 1000),
      ...(data.refresh_token ? { refreshToken: data.refresh_token } : {}),
    });
    return { status: "ok", accessToken: data.access_token };
  } catch {
    return { status: "refresh_failed" };
  }
}
