/**
 * Route pipeline for `app/api/**\/route.ts`: a route declares its policy, the pipeline runs it.
 *
 *   auth → rate limit → params → query → body → handler → error mapping
 *
 * ```ts
 * // app/api/lists/[id]/route.ts
 * import { z } from "zod";
 * import { route, ApiError } from "@/lib/api/route";
 * import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
 *
 * export const PATCH = route(
 *   {
 *     label: "PATCH /api/lists/[id]",           // used in the one console.error of a 500
 *     auth: "user",                             // "public" | "optional" | "user" | { role: "moderator" | "admin" }
 *     rateLimit: RATE_LIMIT_POLICIES.lyrics,    // optional; subject comes from policy.subject
 *     params: z.object({ id: z.string().min(1) }),
 *     query: z.object({ force: z.enum(["1"]).optional() }),
 *     body: z.object({ name: z.string({ error: "Name is required" }).trim().min(1, "Name is required") }),
 *     failure: "Failed to update list",         // client-visible text of a 500 (default "Internal server error")
 *   },
 *   async ({ user, params, body }) => {         // all typed from the schemas; `user` is non-null unless public
 *     const row = await updateList(params.id, user.id, body.name);
 *     if (!row) throw new ApiError(404, "List not found");
 *     return { list: row };                     // plain data → JSON 200; a Response is passed through as is
 *   },
 * );
 * ```
 *
 * Contract
 * - Auth: `public` runs for anyone and never looks up a session (`user` is `null`); `optional` runs for anyone
  but resolves the session when there is one (`user` is `null` when anonymous); `user` needs a session (401 `{error:"Unauthorized"}`);
 *   `{ role }` also needs that role or higher (403 `{error:"Forbidden"}`).
 * - Rate limit: `rateLimit: <policy from RATE_LIMIT_POLICIES>`. The subject comes from `policy.subject`:
 *   `ip` → `getClientIp(request)`, `user` → `user.id` (needs auth ≠ public), `global` → one shared counter.
 *   `ip`/`global` policies run before auth (cheap reject of anonymous floods), `user` policies after it.
 *   Over the limit → 429 `{error}` + `Retry-After`
 *   (`rateLimitMessage` overrides the default message).
 * - `params` (Promise in Next 16, awaited for you), `query` (search params as an object; a key repeated in the
 *   URL becomes an array) and `body` (JSON) are parsed with zod. Failure → 400 `{error: <first issue
 *   message>, details}`: put the client-visible text in the schema (`z.string({ error: "x is required" })`).
 *   Malformed JSON → 400 `{error:"Invalid JSON body"}`. Parsed values replace the raw ones (zod strips unknown keys).
 * - Errors: `throw new ApiError(status, message, extra?)` → `{error: message, ...extra}` with that status
 *   (`extra` carries machine codes, e.g. `{ code: "reauth_required" }`). Any other throw → one
 *   `console.error(label, error)` and a generic 500 `{error: failure}`; driver/internal messages never leave.
 * - Return value: `Response`/`NextResponse` is passed through (SSE, Better Auth handler); anything else is
 *   serialised with `NextResponse.json(data)` (200).
 * - Tests: `createRoute({ getUser, rateLimit })` from `lib/api/pipeline.ts` builds the same pipeline with fake
 *   dependencies; only this file imports Better Auth / DB / Redis.
 * - A route file exports plain `GET`/`POST`/... consts; `export const dynamic = ...` etc. stay as before.
 */
import { getAuthenticatedUser } from "@/lib/middleware/auth";
import { rateLimit } from "@/lib/services/rate-limit";
import { createRoute } from "./pipeline";

export { ApiError, type RouteAuth, type RouteOptions } from "./pipeline";

export const route = createRoute({
  getUser: (request) => getAuthenticatedUser(request),
  rateLimit,
});
