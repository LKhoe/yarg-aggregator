import { NextResponse } from "next/server";
import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { unlockBody } from "@/lib/api/gameplay-schemas";
import { RATE_LIMIT_POLICIES, rateLimit, tooManyRequests } from "@/lib/services/rate-limit";
import { getEventByShareToken, listMedia, listPlays, publicEventView } from "@/lib/services/gameplay";
import { canViewEvent } from "@/lib/services/gameplay-access";
import {
  SHARE_COOKIE_DAYS,
  dummyVerify,
  isShareToken,
  shareBinding,
  shareCookieName,
  shareSecret,
  signShareAccess,
  verifyShareKey,
} from "@/lib/services/gameplay-share";

const tokenParams = z.object({ token: z.string().max(64) });

/** The shared event, once unlocked. Locked, unknown and unshared links all answer the same 401. */
export const GET = route(
  {
    label: "GET /api/gameplay/share/[token]",
    auth: "optional",
    rateLimit: RATE_LIMIT_POLICIES.gameplayShareView,
    params: tokenParams,
    failure: "Failed to load the event",
  },
  async ({ request, user, params }) => {
    const event = isShareToken(params.token) ? await getEventByShareToken(params.token) : null;
    if (!event || !shareBinding(event) || !canViewEvent(request, user, event)) {
      throw new ApiError(401, "Locked", { locked: true });
    }
    const [media, plays] = await Promise.all([listMedia(event.id), listPlays(event.id)]);
    return { event: publicEventView(event), media, plays };
  },
);

/** Checks the key. Limited per IP (pipeline) and per link (below), so short keys can't be guessed. */
export const POST = route(
  {
    label: "POST /api/gameplay/share/[token]",
    auth: "public",
    rateLimit: RATE_LIMIT_POLICIES.gameplayShareUnlock,
    rateLimitMessage: "Too many attempts. Please try again later.",
    params: tokenParams,
    body: unlockBody,
    failure: "Failed to check the key",
  },
  async ({ params, body }) => {
    const valid = isShareToken(params.token);
    if (valid) {
      const perLink = await rateLimit(RATE_LIMIT_POLICIES.gameplayShareUnlockLink, `link:${params.token}`);
      if (!perLink.ok) return tooManyRequests(perLink.retryAfter, "Too many attempts. Please try again later.");
    }
    const event = valid ? await getEventByShareToken(params.token) : null;
    const binding = event ? shareBinding(event) : null;
    const ok = event && binding && event.shareKeyHash
      ? await verifyShareKey(body.key, event.shareKeyHash)
      : await dummyVerify(body.key);
    if (!ok || !event || !binding) throw new ApiError(401, "Wrong link or key");

    const response = NextResponse.json({ success: true });
    response.cookies.set(shareCookieName(event.id), signShareAccess(shareSecret(), event.id, binding), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SHARE_COOKIE_DAYS * 86400,
    });
    return response;
  },
);
