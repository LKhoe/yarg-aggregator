import { db } from "@/lib/db";
import { account } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { createSign } from "crypto";
import { hasRequiredScopes, resolveToken, type TokenOutcome } from "./platform-token";

export { hasRequiredScopes };
export type { TokenOutcome };

function credentials(providerId: string) {
  const prefix = providerId === "google" ? "GOOGLE" : providerId === "spotify" ? "SPOTIFY" : null;
  if (!prefix) return null;
  const clientId = process.env[`${prefix}_CLIENT_ID`];
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * Generate a MusicKit developer token JWT (server-side, used as Bearer token
 * alongside the user's Music-User-Token to call Apple Music API).
 * Uses APPLE_TEAM_ID, APPLE_MUSIC_KEY_ID, APPLE_MUSIC_PRIVATE_KEY env vars.
 */
export function generateAppleMusicDeveloperToken(): string {
  const privateKey = process.env.APPLE_MUSIC_PRIVATE_KEY?.replace(/\\n/g, "\n");
  const teamId = process.env.APPLE_TEAM_ID;
  const keyId = process.env.APPLE_MUSIC_KEY_ID;

  if (!privateKey || !teamId || !keyId) {
    throw new Error(
      "Apple Music not configured: missing APPLE_TEAM_ID, APPLE_MUSIC_KEY_ID, or APPLE_MUSIC_PRIVATE_KEY",
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: "ES256", kid: keyId }),
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: teamId,
      iat: now,
      exp: now + 15552000, // 180 days
    }),
  ).toString("base64url");

  const signingInput = `${header}.${payload}`;
  const sign = createSign("SHA256");
  sign.update(signingInput);
  const signature = sign.sign(
    { key: privateKey, dsaEncoding: "ieee-p1363" },
    "base64url",
  );
  return `${signingInput}.${signature}`;
}

export async function getLinkedAccount(userId: string, providerId: string) {
  const [acc] = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, providerId)))
    .limit(1);
  return acc ?? null;
}

export async function getLastfmUsername(userId: string): Promise<string | null> {
  const acc = await getLinkedAccount(userId, "lastfm");
  return acc?.accountId ?? null;
}

/** Typed outcome for the user's token on a provider (refreshing it when expired). */
export async function resolveAccessToken(userId: string, providerId: string): Promise<TokenOutcome> {
  const acc = await getLinkedAccount(userId, providerId);
  return resolveToken(acc, providerId, {
    fetch,
    now: () => Date.now(),
    credentials,
    saveRefreshed: async (accountId, fields) => {
      await db
        .update(account)
        .set({ ...fields, updatedAt: new Date() })
        .where(eq(account.id, accountId));
    },
  });
}
