import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";
import type { Role } from "@/lib/db/schema";
import { RATE_LIMIT_POLICIES, type RateLimitResult } from "@/lib/services/rate-limit";
import { ApiError, createRoute, type Principal } from "./pipeline";

let currentUser: Principal | null;
let limitResult: RateLimitResult;
const rateLimit = vi.fn(async () => limitResult);
const route = createRoute({ getUser: async () => currentUser, rateLimit });

const as = (role: Role): Principal => ({ id: "u1", profile: { role } });
const req = (url = "http://x/api/t", init?: ConstructorParameters<typeof NextRequest>[1]) =>
  new NextRequest(url, init);
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });

beforeEach(() => {
  currentUser = null;
  limitResult = { ok: true };
  rateLimit.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("auth", () => {
  it("public runs without a user", async () => {
    const h = route({ label: "t", auth: "public" }, ({ user }) => ({ user }));
    const res = await h(req(), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: null });
  });

  it("user: 401 without a session, handler gets the user with one", async () => {
    const handler = vi.fn(({ user }) => ({ id: user.id }));
    const h = route({ label: "t", auth: "user" }, handler);
    const denied = await h(req(), ctx());
    expect(denied.status).toBe(401);
    expect(await denied.json()).toEqual({ error: "Unauthorized" });
    expect(handler).not.toHaveBeenCalled();

    currentUser = as("user");
    const ok = await h(req(), ctx());
    expect(await ok.json()).toEqual({ id: "u1" });
  });

  it("role: 401 anonymous, 403 too low, ok when equal or higher", async () => {
    const h = route({ label: "t", auth: { role: "moderator" } }, () => ({ ok: true }));
    expect((await h(req(), ctx())).status).toBe(401);
    currentUser = as("user");
    const forbidden = await h(req(), ctx());
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: "Forbidden" });
    currentUser = as("moderator");
    expect((await h(req(), ctx())).status).toBe(200);
    currentUser = as("admin");
    expect((await h(req(), ctx())).status).toBe(200);
  });
});

describe("rate limit", () => {
  it("ip policy counts the client ip, before auth", async () => {
    limitResult = { ok: false, retryAfter: 42 };
    const handler = vi.fn();
    const h = route({ label: "t", auth: "user", rateLimit: RATE_LIMIT_POLICIES.musicBatch }, handler);
    const res = await h(req("http://x/api/t", { headers: { "cf-connecting-ip": "1.2.3.4" } }), ctx());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(rateLimit).toHaveBeenCalledWith(RATE_LIMIT_POLICIES.musicBatch, "1.2.3.4");
    expect(handler).not.toHaveBeenCalled();
  });

  it("user policy counts the user id, after auth", async () => {
    const h = route({ label: "t", auth: "user", rateLimit: RATE_LIMIT_POLICIES.lyrics }, () => ({ ok: 1 }));
    expect((await h(req(), ctx())).status).toBe(401);
    expect(rateLimit).not.toHaveBeenCalled();

    currentUser = as("user");
    expect((await h(req(), ctx())).status).toBe(200);
    expect(rateLimit).toHaveBeenCalledWith(RATE_LIMIT_POLICIES.lyrics, "u1");

    limitResult = { ok: false, retryAfter: 7 };
    const res = await h(req(), ctx());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("7");
  });

  it("global policy uses one shared subject", async () => {
    route({ label: "t", auth: "public", rateLimit: RATE_LIMIT_POLICIES.metricsApp }, () => ({}))(req(), ctx());
    await vi.waitFor(() => expect(rateLimit).toHaveBeenCalledWith(RATE_LIMIT_POLICIES.metricsApp, "global"));
  });

  it("refuses to build a user policy on a public route", () => {
    expect(() => route({ label: "t", auth: "public", rateLimit: RATE_LIMIT_POLICIES.lyrics }, () => ({}))).toThrow();
  });
});

describe("validation", () => {
  const h = route(
    {
      label: "t",
      auth: "public",
      params: z.object({ id: z.string().min(1) }),
      query: z.object({ n: z.coerce.number().int().min(1).default(5) }),
      body: z.object({ name: z.string({ error: "Name is required" }).trim().min(1, "Name is required") }),
    },
    ({ params, query, body }) => ({ params, query, body }),
  );
  const post = (url: string, body: unknown) => req(url, { method: "POST", body: JSON.stringify(body) });

  it("passes parsed params, query and body to the handler", async () => {
    const res = await h(post("http://x/api/t?n=3", { name: "  a ", extra: 1 }), ctx({ id: "7" }));
    expect(await res.json()).toEqual({ params: { id: "7" }, query: { n: 3 }, body: { name: "a" } });
  });

  it("400 with the schema's message on a bad body", async () => {
    const res = await h(post("http://x/api/t", {}), ctx({ id: "7" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Name is required");
  });

  it("400 on bad query, bad params and malformed JSON", async () => {
    expect((await h(post("http://x/api/t?n=0", { name: "a" }), ctx({ id: "7" }))).status).toBe(400);
    expect((await h(post("http://x/api/t", { name: "a" }), ctx({ id: "" }))).status).toBe(400);
    const bad = await h(req("http://x/api/t", { method: "POST", body: "{nope" }), ctx({ id: "7" }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "Invalid JSON body" });
  });

  it("does not validate before auth", async () => {
    const guarded = route({ label: "t", auth: "user", body: z.object({}) }, () => ({}));
    expect((await guarded(req("http://x/api/t", { method: "POST", body: "{nope" }), ctx())).status).toBe(401);
  });

  it("repeated query keys become arrays", async () => {
    const m = route({ label: "t", auth: "public", query: z.object({ g: z.array(z.string()) }) }, ({ query }) => query);
    expect(await (await m(req("http://x/api/t?g=a&g=b"), ctx())).json()).toEqual({ g: ["a", "b"] });
  });
});

describe("errors and responses", () => {
  it("maps a thrown ApiError, with extra fields", async () => {
    const h = route({ label: "t", auth: "public" }, () => {
      throw new ApiError(409, "Already running", { code: "busy" });
    });
    const res = await h(req(), ctx());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Already running", code: "busy" });
  });

  it("unknown errors: generic 500, one log, nothing leaked", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const h = route({ label: "GET /api/t", auth: "public", failure: "Failed to fetch t" }, () => {
      throw new Error('connect ECONNREFUSED 10.0.0.5:5432 password authentication failed for user "yarg"');
    });
    const res = await h(req(), ctx());
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "Failed to fetch t" });
    expect(text).not.toMatch(/ECONNREFUSED|password/);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("GET /api/t");
  });

  it("default 500 message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = route({ label: "t", auth: "public" }, async () => {
      throw new Error("boom");
    });
    expect(await (await h(req(), ctx())).json()).toEqual({ error: "Internal server error" });
  });

  it("passes a Response through untouched", async () => {
    const stream = new Response("data: hi\n\n", { headers: { "Content-Type": "text/event-stream" } });
    const h = route({ label: "t", auth: "public" }, () => stream);
    const res = await h(req(), ctx());
    expect(res).toBe(stream);
  });

  it("serialises plain data as JSON 200", async () => {
    const h = route({ label: "t", auth: "public" }, async () => [1, 2]);
    const res = await h(req(), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([1, 2]);
  });
});

describe("optional auth", () => {
  it("runs anonymous with a null user, and with the user when signed in", async () => {
    const h = route({ label: "t", auth: "optional" }, ({ user }) => ({ id: user?.id ?? null }));
    expect(await (await h(req(), ctx())).json()).toEqual({ id: null });
    currentUser = as("user");
    expect(await (await h(req(), ctx())).json()).toEqual({ id: "u1" });
  });

  it("custom 429 message", async () => {
    limitResult = { ok: false, retryAfter: 3 };
    const h = route(
      { label: "t", auth: "public", rateLimit: RATE_LIMIT_POLICIES.musicBatch, rateLimitMessage: "Slow down" },
      () => ({}),
    );
    expect(await (await h(req(), ctx())).json()).toEqual({ error: "Slow down" });
  });
});
