import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";

// Bodies the clients really send, run through each route's own body schema. Catches a schema
// that rejects a field the client leaves out (zod v4: `z.unknown().transform(...)` is required).
async function bodySchema(path: string, method: string): Promise<z.ZodType> {
  const mod = (await import(/* @vite-ignore */ `@/app/api/${path}/route`)) as Record<
    string,
    { policy: { body: z.ZodType | null } }
  >;
  const schema = mod[method].policy.body;
  if (!schema) throw new Error(`${method} /api/${path} has no body schema`);
  return schema;
}

describe("route bodies accept what clients send", () => {
  it.each([
    ["providers", "POST", { source: "rhythmverse" }, { source: "rhythmverse", action: "fetch", mode: "incremental" }],
    ["providers", "POST", { source: "enchor", mode: "full" }, { source: "enchor", action: "fetch", mode: "full" }],
    ["providers", "POST", { source: "enchor", action: "retry_gaps" }, { action: "retry_gaps" }],
    ["providers", "DELETE", { source: "enchor" }, { source: "enchor" }],
    ["users/me/devices", "POST", { fingerprint: "abc" }, { fingerprint: "abc" }],
    ["admin/agent", "POST", { message: "hi" }, { message: "hi", locale: "en" }],
  ] as const)("%s %s %j", async (path, method, body, expected) => {
    const result = (await bodySchema(path, method)).safeParse(body);
    expect(result.error?.issues ?? []).toEqual([]);
    expect(result.data).toMatchObject(expected);
  });

  it("no route has a required lenient field", () => {
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : n === "route.ts" ? [p] : [];
      });
    })("app/api");
    const offenders = files.filter((f) => /z\.(unknown|any)\(\)\.transform\(/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
