import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { handleOAuthUserInfo } from "better-auth/oauth2";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountLinking, mapSpotifyProfile } from "./auth-linking";

// Runs Better Auth's own "find or create the user of this OAuth sign-in" with the app's linking rules.
type Row = Record<string, unknown>;
const owner = { id: "owner", name: "Owner", email: "owner@example.com", emailVerified: true, createdAt: new Date(), updatedAt: new Date() };

let db: { user: Row[]; account: Row[]; session: Row[]; verification: Row[] };
beforeEach(() => {
  db = {
    user: [{ ...owner }],
    account: [{ id: "a1", userId: "owner", providerId: "google", accountId: "g-1", createdAt: new Date(), updatedAt: new Date() }],
    session: [],
    verification: [],
  };
});

async function signInWith(providerId: string, accountId: string, user: { email: string; emailVerified: boolean }) {
  const auth = betterAuth({
    baseURL: "http://localhost:3000",
    secret: "test-secret-test-secret-test-secret",
    database: memoryAdapter(db),
    account: { accountLinking },
  });
  const context = await auth.$context;
  const result = await handleOAuthUserInfo({ context, headers: new Headers() } as never, {
    userInfo: { id: accountId, name: "Someone", ...user },
    account: { providerId, accountId, accessToken: "t" },
    source: { method: "oauth", oauth: { providerId, profile: {} } },
  } as never);
  return result.data?.user.id;
}

describe("account linking", () => {
  it("does not let a Spotify account with the owner's e-mail in as the owner", async () => {
    const profile = { id: "Attacker", email: owner.email };
    const id = await signInWith("spotify", profile.id, mapSpotifyProfile(profile));
    expect(id).toBeTruthy();
    expect(id).not.toBe("owner");
    expect(db.account.filter((a) => a.userId === "owner")).toHaveLength(1);
  });

  it("would have let it in with Spotify's own e-mail (what the mapping prevents)", async () => {
    expect(await signInWith("spotify", "Attacker", { email: owner.email, emailVerified: false })).toBe("owner");
  });

  it("still signs in a user whose Spotify account is already linked", async () => {
    db.account.push({ id: "a2", userId: "owner", providerId: "spotify", accountId: "mine", createdAt: new Date(), updatedAt: new Date() });
    expect(await signInWith("spotify", "mine", mapSpotifyProfile({ id: "mine" }))).toBe("owner");
  });

  it("still links Apple by its verified e-mail", async () => {
    expect(await signInWith("apple", "apple-1", { email: owner.email, emailVerified: true })).toBe("owner");
  });
});

// The whole "connect Spotify" round trip (linkSocial → Spotify → callback), with Spotify's API faked.
describe("connecting Spotify from a session", () => {
  afterEach(() => vi.unstubAllGlobals());

  const cookiesOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]);
  const base = "http://localhost:3000/api/auth";

  async function connect(spotifyId: string) {
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/api/token")) return Response.json({ access_token: "tok", token_type: "Bearer", expires_in: 3600, scope: "user-library-read" });
      if (url.includes("/v1/me")) return Response.json({ id: spotifyId, display_name: "S", email: "other@example.com", images: [] });
      throw new Error(`unexpected fetch ${url}`);
    });
    const auth = betterAuth({
      baseURL: "http://localhost:3000",
      secret: "test-secret-test-secret-test-secret",
      database: memoryAdapter(db),
      emailAndPassword: { enabled: true }, // only to get a session here
      socialProviders: { spotify: { clientId: "id", clientSecret: "secret", mapProfileToUser: mapSpotifyProfile } },
      account: { accountLinking },
    });
    const post = (path: string, body: object, cookie = "") =>
      auth.handler(new Request(base + path, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie },
        body: JSON.stringify(body),
      }));

    const signUp = await post("/sign-up/email", { email: "me@example.com", password: "password-123", name: "Me" });
    const session = cookiesOf(signUp);
    const me = db.user.find((u) => u.email === "me@example.com")!;
    const link = await post(
      "/link-social",
      { provider: "spotify", callbackURL: "/lists?import=spotify", errorCallbackURL: "/lists?import=failed" },
      session.join("; "),
    );
    const { url } = (await link.json()) as { url: string };
    const state = new URL(url).searchParams.get("state");
    const back = await auth.handler(
      new Request(`${base}/callback/spotify?code=c&state=${state}`, { headers: { cookie: [...session, ...cookiesOf(link)].join("; ") } }),
    );
    return { me, location: back.headers.get("location") };
  }

  it("attaches it to the signed-in user, though the e-mails differ, and keeps their e-mail", async () => {
    const { me, location } = await connect("Spot1");
    expect(location).toContain("/lists?import=spotify");
    expect(location).not.toContain("error");
    expect(db.account.find((a) => a.providerId === "spotify")).toMatchObject({ userId: me.id, accountId: "Spot1" });
    expect(db.user.find((u) => u.id === me.id)?.email).toBe("me@example.com");
  });

  it("refuses an account that belongs to another user, with the error the lists page reads", async () => {
    db.account.push({ id: "a9", userId: "owner", providerId: "spotify", accountId: "Taken", createdAt: new Date(), updatedAt: new Date() });
    const { location } = await connect("Taken");
    expect(location).toContain("/lists?import=failed&error=account_already_linked_to_different_user");
    expect(db.account.filter((a) => a.providerId === "spotify")).toHaveLength(1);
  });
});
