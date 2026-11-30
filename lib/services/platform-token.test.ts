import { describe, expect, it, vi } from "vitest";
import { hasRequiredScopes, resolveToken, type TokenAccount, type TokenDeps } from "./platform-token";

const NOW = Date.UTC(2026, 0, 1);
const SPOTIFY_SCOPES = "playlist-read-private,playlist-read-collaborative,user-library-read";

const account = (over: Partial<TokenAccount> = {}): TokenAccount => ({
  id: "acc1",
  accessToken: "old",
  refreshToken: "refresh",
  accessTokenExpiresAt: new Date(NOW + 60 * 60 * 1000),
  scope: SPOTIFY_SCOPES,
  ...over,
});

function deps(over: Partial<TokenDeps> = {}) {
  const saved: unknown[] = [];
  const d: TokenDeps = {
    fetch: vi.fn(async () =>
      new Response(JSON.stringify({ access_token: "new", expires_in: 3600, refresh_token: "rotated" })),
    ) as unknown as typeof fetch,
    now: () => NOW,
    credentials: () => ({ clientId: "id", clientSecret: "secret" }),
    saveRefreshed: async (id, fields) => void saved.push({ id, ...fields }),
    ...over,
  };
  return { d, saved };
}

describe("resolveToken", () => {
  it("not linked: no account, or no stored token", async () => {
    expect(await resolveToken(null, "spotify", deps().d)).toEqual({ status: "not_linked" });
    expect(await resolveToken(account({ accessToken: null }), "spotify", deps().d)).toEqual({ status: "not_linked" });
  });

  it("unknown provider", async () => {
    expect(await resolveToken(account(), "tidal", deps().d)).toEqual({ status: "unsupported" });
  });

  it("missing scopes, even if the token is fresh", async () => {
    expect(await resolveToken(account({ scope: "user-library-read" }), "spotify", deps().d)).toEqual({
      status: "missing_scopes",
    });
    expect(await resolveToken(account({ scope: null }), "google", deps().d)).toEqual({ status: "missing_scopes" });
  });

  it("fresh token is returned without a refresh", async () => {
    const { d } = deps();
    expect(await resolveToken(account(), "spotify", d)).toEqual({ status: "ok", accessToken: "old" });
    expect(d.fetch).not.toHaveBeenCalled();
  });

  it("tokens without expiry (Last.fm, Apple-style) never refresh and need no scopes", async () => {
    const { d } = deps();
    expect(await resolveToken(account({ accessTokenExpiresAt: null, scope: null }), "lastfm", d)).toEqual({
      status: "ok",
      accessToken: "old",
    });
    expect(d.fetch).not.toHaveBeenCalled();
  });

  it("expired (or inside the 5 minute buffer): refreshes, saves, returns the new token", async () => {
    const { d, saved } = deps();
    const soon = account({ accessTokenExpiresAt: new Date(NOW + 60_000) });
    expect(await resolveToken(soon, "spotify", d)).toEqual({ status: "ok", accessToken: "new" });
    expect(saved).toEqual([
      { id: "acc1", accessToken: "new", accessTokenExpiresAt: new Date(NOW + 3600_000), refreshToken: "rotated" },
    ]);
    const [url, init] = vi.mocked(d.fetch).mock.calls[0];
    expect(url).toBe("https://accounts.spotify.com/api/token");
    expect(String((init as RequestInit).body)).toContain("grant_type=refresh_token");
  });

  it("keeps the old refresh token when the provider doesn't rotate it", async () => {
    const { d, saved } = deps({
      fetch: (async () => new Response(JSON.stringify({ access_token: "n2", expires_in: 10 }))) as unknown as typeof fetch,
    });
    await resolveToken(account({ accessTokenExpiresAt: new Date(NOW - 1) }), "spotify", d);
    expect(saved[0]).not.toHaveProperty("refreshToken");
  });

  it.each([
    ["refresh refused", { fetch: (async () => new Response("{}", { status: 400 })) as unknown as typeof fetch }, {}],
    ["network error", { fetch: (async () => Promise.reject(new Error("down"))) as unknown as typeof fetch }, {}],
    ["no refresh token", {}, { refreshToken: null }],
    ["no client credentials", { credentials: () => null }, {}],
    ["malformed response", { fetch: (async () => new Response("{}")) as unknown as typeof fetch }, {}],
  ])("expired and %s: refresh_failed", async (_name, depOver, accOver) => {
    const { d, saved } = deps(depOver);
    const expired = account({ accessTokenExpiresAt: new Date(NOW - 1000), ...accOver });
    expect(await resolveToken(expired, "spotify", d)).toEqual({ status: "refresh_failed" });
    expect(saved).toEqual([]);
  });
});

describe("hasRequiredScopes", () => {
  it("needs every scope; providers without scopes always pass; unknown fails", () => {
    expect(hasRequiredScopes(SPOTIFY_SCOPES, "spotify")).toBe(true);
    expect(hasRequiredScopes("playlist-read-private", "spotify")).toBe(false);
    expect(hasRequiredScopes(null, "apple")).toBe(true);
    expect(hasRequiredScopes(null, "unknown")).toBe(false);
  });
});
