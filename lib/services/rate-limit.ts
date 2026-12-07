import { NextResponse } from "next/server";
import { getRedisClient } from "@/lib/redis";

/**
 * Client IP behind the Cloudflare tunnel: the single identity rule for every rate limit.
 * `cf-connecting-ip` is set by Cloudflare itself and cannot be spoofed by the client. Fallback:
 * the LAST `x-forwarded-for` entry, the one appended by the closest proxy (the first entries are
 * whatever the client sent).
 */
export function getClientIp(request: { headers: Pick<Headers, "get"> }): string {
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = request.headers.get("x-forwarded-for");
  const last = forwarded?.split(",").at(-1)?.trim();
  return last || "unknown";
}

export type RateLimitResult = { ok: true } | { ok: false; retryAfter: number };

export interface RateLimitPolicy {
  /** Key segment: Redis keys are `ratelimit:<name>:<subject>`. */
  name: string;
  limit: number;
  windowSeconds: number;
  /** Who is counted: the client IP (`getClientIp`), a user id, or one shared counter. */
  subject: "ip" | "user" | "global";
  store: "redis" | "memory";
  /**
   * `closed` (default): a store error rejects, so the route fails. `open`: errors and a store
   * slower than `timeoutMs` let the request through (the Redis client queues commands forever
   * while it is unreachable, hence the timeout).
   */
  failMode?: "closed" | { open: { timeoutMs: number } };
}

export const RATE_LIMIT_POLICIES = {
  /** Auth endpoints. */
  auth: { name: "auth", limit: 10, windowSeconds: 900, subject: "ip", store: "redis" },
  /** AI agent endpoint. */
  agent: { name: "agent", limit: 30, windowSeconds: 600, subject: "user", store: "redis" },
  /** Shared installed-songs catalog uploads. */
  installedSongs: { name: "installed-songs", limit: 10, windowSeconds: 600, subject: "user", store: "redis" },
  /** Unauthenticated batch music lookup. */
  musicBatch: { name: "music-batch", limit: 60, windowSeconds: 600, subject: "ip", store: "redis" },
  /** External lyrics-lookup proxy (3 upstream calls per request). */
  lyrics: { name: "lyrics", limit: 20, windowSeconds: 600, subject: "user", store: "redis" },
  /** External playlist URL import (Spotify/YouTube quota). */
  importUrl: { name: "import-url", limit: 15, windowSeconds: 600, subject: "user", store: "redis" },
  /** Unauthenticated music search: the main read path, fails open when Redis is down. */
  musicSearch: {
    name: "music-search",
    limit: 120,
    windowSeconds: 60,
    subject: "ip",
    store: "redis",
    failMode: { open: { timeoutMs: 1000 } },
  },
  /** Gameplay uploads (video parts, photos, thumbnails) by staff. A 2 GB video is 256 parts. */
  gameplayUpload: { name: "gameplay-upload", limit: 1500, windowSeconds: 3600, subject: "user", store: "redis" },
  /** Share key attempts per client IP: the brute-force guard for the short keys. */
  gameplayShareUnlock: { name: "gameplay-unlock", limit: 10, windowSeconds: 900, subject: "ip", store: "redis" },
  /**
   * Share key attempts per link, whatever the IP (counted by the unlock route with the token as subject):
   * a distributed guess at one link stops after this many tries an hour.
   */
  gameplayShareUnlockLink: { name: "gameplay-unlock-link", limit: 30, windowSeconds: 3600, subject: "global", store: "redis" },
  /** Shared event pages and their files (a video seek is one ranged request). In memory, fails open. */
  gameplayShareView: { name: "gameplay-view", limit: 600, windowSeconds: 60, subject: "ip", store: "memory" },
  /** Browser metrics beacon, per client IP. In process memory: the keys never leave it. */
  metrics: { name: "metrics", limit: 30, windowSeconds: 60, subject: "ip", store: "memory" },
  /** Browser metrics beacon, one counter for the whole app. */
  metricsApp: { name: "metrics-app", limit: 600, windowSeconds: 60, subject: "global", store: "memory" },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitPolicyName = keyof typeof RATE_LIMIT_POLICIES;

/** Internal seam: count one hit for `key` in a fixed window. */
export interface RateLimitStore {
  hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>;
}

export function createRedisStore(getClient: () => ReturnType<typeof getRedisClient> = getRedisClient): RateLimitStore {
  return {
    async hit(key, limit, windowSeconds) {
      const redis = getClient();
      // INCR + EXPIRE NX in one MULTI: a crash between the two can't leave a key without TTL.
      // (Keys still go through the prefixed client: the ACL only allows yarg:*.)
      const results = await redis.multi().incr(key).expire(key, windowSeconds, "NX").exec();
      const count = Number(results?.[0]?.[1] ?? 0);
      if (count > limit) {
        const ttl = await redis.ttl(key);
        return { ok: false, retryAfter: ttl > 0 ? ttl : windowSeconds };
      }
      return { ok: true };
    },
  };
}

/**
 * Fixed window in this process's memory. The keys (client IPs) live only here, for at most one
 * window, and are never logged or sent anywhere.
 */
export function createMemoryStore({
  now = Date.now,
  maxKeys = 10000,
}: { now?: () => number; maxKeys?: number } = {}): RateLimitStore {
  const hits = new Map<string, { start: number; count: number; windowMs: number }>();
  return {
    async hit(key, limit, windowSeconds) {
      const t = now();
      const windowMs = windowSeconds * 1000;
      let h = hits.get(key);
      if (!h || t - h.start >= windowMs) {
        if (!h && hits.size >= maxKeys) {
          // full: drop expired windows, and everything if that isn't enough
          for (const [k, v] of hits) if (t - v.start >= v.windowMs) hits.delete(k);
          if (hits.size >= maxKeys) hits.clear();
        }
        h = { start: t, count: 0, windowMs };
        hits.set(key, h);
      }
      h.count++;
      if (h.count <= limit) return { ok: true };
      return { ok: false, retryAfter: Math.max(1, Math.ceil((h.start + windowMs - t) / 1000)) };
    },
  };
}

export function createRateLimit(stores: { redis: RateLimitStore; memory: RateLimitStore }) {
  return async function rateLimit(policy: RateLimitPolicy, subject: string): Promise<RateLimitResult> {
    const key = `ratelimit:${policy.name}:${subject}`;
    const run = stores[policy.store].hit(key, policy.limit, policy.windowSeconds);
    const mode = policy.failMode;
    if (!mode || mode === "closed") return run;

    const open: RateLimitResult = { ok: true };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<RateLimitResult>((resolve) => {
      timer = setTimeout(() => resolve(open), mode.open.timeoutMs);
    });
    try {
      return await Promise.race([run.catch(() => open), timeout]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** `rateLimit(RATE_LIMIT_POLICIES.auth, getClientIp(request))` → `{ ok: true } | { ok: false, retryAfter }`. */
export const rateLimit = createRateLimit({ redis: createRedisStore(), memory: createMemoryStore() });

/** The 429 the routes return, with `Retry-After`. */
export function tooManyRequests(retryAfter: number, message = "Too many requests. Please slow down.") {
  return NextResponse.json(
    { error: message },
    { status: 429, headers: retryAfter ? { "Retry-After": String(retryAfter) } : undefined },
  );
}
