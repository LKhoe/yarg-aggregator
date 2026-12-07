import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Sharing an event: a link with a random token (unguessable, 128 bits) plus a short key the admin
 * picks and tells people. The key is stored as an scrypt hash; a correct key gets a signed cookie
 * for that event, valid while the link and the key stay the same (changing or removing either revokes it).
 * Brute force on the key is bounded by the rate limits of the unlock route (per IP and per link).
 */

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 } as const;
export const SHARE_COOKIE_DAYS = 30;

function scrypt(password: string, salt: Buffer, keylen: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** Keys are typed by people from a message: ignore case and surrounding spaces. */
export function normalizeShareKey(key: string): string {
  return key.trim().toLowerCase();
}

export function newShareToken(): string {
  return randomBytes(16).toString("base64url");
}

export function isShareToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(value);
}

export async function hashShareKey(key: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(normalizeShareKey(key), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifyShareKey(key: string, stored: string): Promise<boolean> {
  const [scheme, n, saltText, hashText] = stored.split("$");
  if (scheme !== "scrypt" || !n || !saltText || !hashText) return false;
  const expected = Buffer.from(hashText, "base64url");
  const actual = await scrypt(normalizeShareKey(key), Buffer.from(saltText, "base64url"), expected.length, {
    N: Number(n),
    r: SCRYPT.r,
    p: SCRYPT.p,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Runs the same scrypt work as a real check, so an unknown link answers as slowly as a wrong key. */
export async function dummyVerify(key: string): Promise<false> {
  await scrypt(normalizeShareKey(key), randomBytes(16), SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return false;
}

/** What an access cookie is bound to: changing the link or the key invalidates it. */
export function shareBinding(event: { shareToken: string | null; shareKeyHash: string | null }): string | null {
  return event.shareToken && event.shareKeyHash ? `${event.shareToken}:${event.shareKeyHash}` : null;
}

export function shareCookieName(eventId: string): string {
  return `gp_${eventId.replace(/[^A-Za-z0-9-]/g, "")}`;
}

function signature(secret: string, eventId: string, binding: string, expires: number): string {
  return createHmac("sha256", secret).update(`gameplay-share\n${eventId}\n${binding}\n${expires}`).digest("base64url");
}

export function signShareAccess(secret: string, eventId: string, binding: string, now = Date.now()): string {
  const expires = Math.floor(now / 1000) + SHARE_COOKIE_DAYS * 86400;
  return `${expires}.${signature(secret, eventId, binding, expires)}`;
}

export function verifyShareAccess(
  secret: string,
  cookie: string | undefined,
  eventId: string,
  binding: string | null,
  now = Date.now(),
): boolean {
  if (!cookie || !binding) return false;
  const [expText, sig] = cookie.split(".");
  const expires = Number(expText);
  if (!Number.isInteger(expires) || !sig || expires * 1000 < now) return false;
  const expected = Buffer.from(signature(secret, eventId, binding, expires));
  const actual = Buffer.from(sig);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function shareSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not configured");
  return secret;
}
