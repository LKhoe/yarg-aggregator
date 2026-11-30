import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/redis", () => ({ getRedisClient: vi.fn() }));
vi.mock("@/lib/metrics/forward", () => ({ sendToMetrics: vi.fn() }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: vi.fn() }));

import { NextRequest } from "next/server";
import {
  createMemoryStore,
  createRateLimit,
  getClientIp,
  RATE_LIMIT_POLICIES,
  tooManyRequests,
  type RateLimitPolicy,
  type RateLimitStore,
} from "./rate-limit";

const req = (h: Record<string, string>) => ({ headers: new Headers(h) });

describe("getClientIp", () => {
  it.each([
    ["cf header wins over x-forwarded-for", { "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9, 5.6.7.8" }, "1.2.3.4"],
    ["cf header is trimmed", { "cf-connecting-ip": "  1.2.3.4 " }, "1.2.3.4"],
    ["last of several hops", { "x-forwarded-for": "6.6.6.6, 7.7.7.7, 5.6.7.8" }, "5.6.7.8"],
    ["single hop", { "x-forwarded-for": "5.6.7.8" }, "5.6.7.8"],
    ["whitespace around hops", { "x-forwarded-for": "6.6.6.6 ,  5.6.7.8  " }, "5.6.7.8"],
    ["empty xff", { "x-forwarded-for": "" }, "unknown"],
    ["blank cf falls through to xff", { "cf-connecting-ip": "   ", "x-forwarded-for": "5.6.7.8" }, "5.6.7.8"],
    ["blank everything", { "cf-connecting-ip": " ", "x-forwarded-for": " , " }, "unknown"],
    ["no headers", {}, "unknown"],
  ])("%s", (_n, headers, expected) => {
    expect(getClientIp(req(headers))).toBe(expected);
  });
});

const policy = (over: Partial<RateLimitPolicy> = {}): RateLimitPolicy => ({
  name: "t",
  limit: 2,
  windowSeconds: 10,
  subject: "ip",
  store: "memory",
  ...over,
});

describe("memory store window counting", () => {
  it("allows up to the limit, then blocks with the remaining window as retryAfter", async () => {
    let t = 1_000_000;
    const memory = createMemoryStore({ now: () => t });
    const rl = createRateLimit({ memory, redis: memory });
    const p = policy();
    expect(await rl(p, "a")).toEqual({ ok: true });
    t += 3000;
    expect(await rl(p, "a")).toEqual({ ok: true });
    expect(await rl(p, "a")).toEqual({ ok: false, retryAfter: 7 });
    t += 6100;
    expect(await rl(p, "a")).toEqual({ ok: false, retryAfter: 1 });
  });

  it("starts a new window after it expires and counts subjects separately", async () => {
    let t = 0;
    const memory = createMemoryStore({ now: () => t });
    const rl = createRateLimit({ memory, redis: memory });
    const p = policy({ limit: 1 });
    expect((await rl(p, "a")).ok).toBe(true);
    expect((await rl(p, "a")).ok).toBe(false);
    expect((await rl(p, "b")).ok).toBe(true);
    t += 10_000;
    expect((await rl(p, "a")).ok).toBe(true);
  });

  it("routes by policy.store and builds the ratelimit:<name>:<subject> key", async () => {
    const calls: string[] = [];
    const spy = (tag: string): RateLimitStore => ({
      hit: async (key, limit, win) => {
        calls.push(`${tag}|${key}|${limit}|${win}`);
        return { ok: true };
      },
    });
    const rl = createRateLimit({ redis: spy("redis"), memory: spy("memory") });
    await rl(RATE_LIMIT_POLICIES.installedSongs, "u1");
    await rl(RATE_LIMIT_POLICIES.metrics, "1.2.3.4");
    expect(calls).toEqual([
      "redis|ratelimit:installed-songs:u1|10|600",
      "memory|ratelimit:metrics:1.2.3.4|30|60",
    ]);
  });
});

describe("failure modes", () => {
  afterEach(() => vi.useRealTimers());
  const throwing: RateLimitStore = { hit: () => Promise.reject(new Error("redis down")) };
  const hanging: RateLimitStore = { hit: () => new Promise(() => {}) };

  it("fails closed by default: a store error rejects", async () => {
    const rl = createRateLimit({ redis: throwing, memory: throwing });
    await expect(rl(policy({ store: "redis" }), "a")).rejects.toThrow("redis down");
  });

  it("fail-open lets the request through on a store error", async () => {
    const rl = createRateLimit({ redis: throwing, memory: throwing });
    const p = policy({ store: "redis", failMode: { open: { timeoutMs: 1000 } } });
    expect(await rl(p, "a")).toEqual({ ok: true });
  });

  it("fail-open lets the request through when the store hangs past the timeout", async () => {
    vi.useFakeTimers();
    const rl = createRateLimit({ redis: hanging, memory: hanging });
    const p = policy({ store: "redis", failMode: { open: { timeoutMs: 1000 } } });
    const result = rl(p, "a");
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toEqual({ ok: true });
  });

  it("fail-open still blocks when the store answers in time", async () => {
    const blocked: RateLimitStore = { hit: async () => ({ ok: false, retryAfter: 5 }) };
    const rl = createRateLimit({ redis: blocked, memory: blocked });
    const p = policy({ store: "redis", failMode: { open: { timeoutMs: 1000 } } });
    expect(await rl(p, "a")).toEqual({ ok: false, retryAfter: 5 });
  });

  it("only musicSearch fails open", () => {
    const open = Object.entries(RATE_LIMIT_POLICIES).filter(([, p]) => "failMode" in p);
    expect(open.map(([k]) => k)).toEqual(["musicSearch"]);
  });
});

describe("tooManyRequests", () => {
  it("builds the 429 with Retry-After", async () => {
    const res = tooManyRequests(42);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(await res.json()).toEqual({ error: "Too many requests. Please slow down." });
  });
});

describe("metrics route uses the same client identity", () => {
  it("cannot be bypassed by rotating the first x-forwarded-for hop", async () => {
    const { POST } = await import("@/app/api/metrics/route");
    const send = (first: string, last: string) =>
      POST(
        new NextRequest("http://localhost/api/metrics", {
          method: "POST",
          body: "{}",
          headers: {
            "sec-fetch-site": "same-origin",
            "content-type": "text/plain",
            "x-forwarded-for": `${first}, ${last}`,
          },
        }),
      );
    // 30 allowed per client (their bad body gets 400), the 31st from the same last hop is 429
    for (let i = 0; i < 30; i++) expect((await send(`10.0.0.${i}`, "5.6.7.8")).status).toBe(400);
    expect((await send("10.9.9.9", "5.6.7.8")).status).toBe(429);
    expect((await send("10.9.9.9", "5.6.7.9")).status).toBe(400);
  });
});
