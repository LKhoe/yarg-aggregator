/**
 * The pipeline itself, free of Better Auth, DB and Redis so it can be tested with fakes.
 * Routes import `route` from `@/lib/api/route`, which wires the real dependencies; the contract is
 * documented there.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Role } from "@/lib/db/schema";
import {
  getClientIp,
  tooManyRequests,
  type RateLimitPolicy,
  type RateLimitResult,
} from "@/lib/services/rate-limit";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type RouteAuth = "public" | "optional" | "user" | { role: Role };

/** What the pipeline needs to know about a signed-in user. */
export interface Principal {
  id: string;
  profile: { role: Role };
}

export interface RouteDeps<U extends Principal> {
  /** Resolves the session user, `null` when there is none (and on any resolver failure). */
  getUser(request: NextRequest): Promise<U | null>;
  rateLimit(policy: RateLimitPolicy, subject: string): Promise<RateLimitResult>;
}

type Schema = z.ZodType;
type Out<S extends Schema | undefined> = S extends Schema ? z.output<S> : undefined;

export interface RouteOptions<
  A extends RouteAuth,
  P extends Schema | undefined,
  Q extends Schema | undefined,
  B extends Schema | undefined,
> {
  /** Name for the error log, e.g. `"GET /api/lists/[id]"`. */
  label: string;
  auth: A;
  rateLimit?: RateLimitPolicy;
  /** Message of the 429 body (default: `tooManyRequests`'s). */
  rateLimitMessage?: string;
  params?: P;
  query?: Q;
  body?: B;
  /** Client-visible message of an unexpected (500) failure. */
  failure?: string;
}

export interface RouteContext<U, P, Q, B> {
  request: NextRequest;
  user: U;
  params: P;
  query: Q;
  body: B;
}

type RouteHandlerContext = { params: Promise<Record<string, string | string[] | undefined>> };

const ROLE_RANK: Record<Role, number> = { user: 0, moderator: 1, admin: 2 };

function hasRole(have: Role, need: Role): boolean {
  return ROLE_RANK[have] >= ROLE_RANK[need];
}

function validationError(error: z.ZodError) {
  const details = error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message }));
  return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid request", details }, { status: 400 });
}

function searchParamsObject(request: NextRequest): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of request.nextUrl.searchParams) {
    const prev = out[key];
    out[key] = prev === undefined ? value : Array.isArray(prev) ? [...prev, value] : [prev, value];
  }
  return out;
}

/** The Next handler, plus the declared policy (read by the policy table test; never by the app). */
export type RouteHandler = ((request: NextRequest, context?: RouteHandlerContext) => Promise<Response>) & {
  policy: { label: string; auth: RouteAuth; rateLimit: string | null; body: Schema | null };
};

export function createRoute<U extends Principal>(deps: RouteDeps<U>) {
  return function route<
    A extends RouteAuth,
    P extends Schema | undefined = undefined,
    Q extends Schema | undefined = undefined,
    B extends Schema | undefined = undefined,
  >(
    options: RouteOptions<A, P, Q, B>,
    handler: (
      ctx: RouteContext<A extends "public" | "optional" ? U | null : U, Out<P>, Out<Q>, Out<B>>,
    ) => Promise<unknown> | unknown,
  ): RouteHandler {
    const { auth, rateLimit: policy } = options;
    if (policy?.subject === "user" && (auth === "public" || auth === "optional")) {
      throw new Error(`${options.label}: a "user" rate limit needs auth`);
    }
    const role = typeof auth === "object" ? auth.role : null;

    const handle = async (request: NextRequest, context?: RouteHandlerContext): Promise<Response> => {
      try {
        const limit = async (subject: string) => {
          if (!policy) return null;
          const r = await deps.rateLimit(policy, subject);
          return r.ok ? null : tooManyRequests(r.retryAfter, options.rateLimitMessage);
        };

        if (policy && policy.subject !== "user") {
          const limited = await limit(policy.subject === "ip" ? getClientIp(request) : "global");
          if (limited) return limited;
        }

        let user: U | null = null;
        if (auth !== "public") {
          user = await deps.getUser(request);
          if (!user && auth !== "optional") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
          if (user && role && !hasRole(user.profile.role, role)) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 });
          }
        }

        if (policy?.subject === "user") {
          const limited = await limit(user!.id);
          if (limited) return limited;
        }

        const ctx = { request, user, params: undefined, query: undefined, body: undefined } as {
          request: NextRequest;
          user: U | null;
          params: unknown;
          query: unknown;
          body: unknown;
        };

        if (options.params) {
          const parsed = options.params.safeParse((await context?.params) ?? {});
          if (!parsed.success) return validationError(parsed.error);
          ctx.params = parsed.data;
        }
        if (options.query) {
          const parsed = options.query.safeParse(searchParamsObject(request));
          if (!parsed.success) return validationError(parsed.error);
          ctx.query = parsed.data;
        }
        if (options.body) {
          let raw: unknown;
          try {
            raw = await request.json();
          } catch {
            return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
          }
          const parsed = options.body.safeParse(raw);
          if (!parsed.success) return validationError(parsed.error);
          ctx.body = parsed.data;
        }

        const result = await handler(ctx as RouteContext<A extends "public" | "optional" ? U | null : U, Out<P>, Out<Q>, Out<B>>);
        return result instanceof Response ? result : NextResponse.json(result);
      } catch (error) {
        if (error instanceof ApiError) {
          return NextResponse.json({ error: error.message, ...error.extra }, { status: error.status });
        }
        console.error(`[api] ${options.label}:`, error);
        return NextResponse.json({ error: options.failure ?? "Internal server error" }, { status: 500 });
      }
    };

    return Object.assign(handle, { policy: { label: options.label, auth, rateLimit: policy?.name ?? null, body: options.body ?? null } });
  };
}
