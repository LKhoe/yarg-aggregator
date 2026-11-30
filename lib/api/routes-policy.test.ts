import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Waves: these still use their own auth until they move onto the pipeline.
const NOT_MIGRATED = ["app/api/admin/agent/route.ts"];

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? routeFiles(p) : name === "route.ts" ? [p] : [];
  });
}

describe("every route is on the pipeline", () => {
  const files = routeFiles("app/api").filter((f) => !NOT_MIGRATED.some((n) => f.startsWith(n)));

  it("finds the routes", () => expect(files.length).toBeGreaterThan(30));

  it.each(files)("%s", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).toContain('from "@/lib/api/route"');
    // auth is the pipeline's job, not the handler's
    expect(src).not.toMatch(/getAuthenticatedUser|withAuth|hasPermission/);
    // handlers are consts built by route(...), never hand-written functions
    expect(src).not.toMatch(/export (async )?function (GET|POST|PUT|PATCH|DELETE)\b/);
  });
});

describe("declared policies", () => {
  const policy = async (path: string, method: string) => {
    const mod = (await import(/* @vite-ignore */ `@/app/api/${path}/route`)) as Record<string, { policy?: unknown }>;
    return mod[method].policy;
  };

  it.each([
    ["admin/users", "GET", { role: "admin" }, null],
    ["admin/installations/[id]", "DELETE", { role: "admin" }, null],
    ["providers", "POST", { role: "moderator" }, null],
    ["providers/events", "GET", { role: "moderator" }, null],
    ["lists", "POST", "user", null],
    ["lists/[id]", "GET", "optional", null],
    ["installed-songs", "POST", "user", "installed-songs"],
    ["music/lyrics", "GET", "user", "lyrics"],
    ["import/url", "POST", "user", "import-url"],
    ["import/accounts", "GET", "user", null],
    ["music", "GET", "optional", "music-search"],
    ["music", "POST", "public", "music-batch"],
    ["auth/[...all]", "POST", "public", "auth"],
    ["users/[username]", "GET", "public", null],
    ["genres", "GET", "public", null],
  ] as const)("%s %s", async (path, method, auth, limit) => {
    expect(await policy(path, method)).toMatchObject({ auth, rateLimit: limit });
  });
});
