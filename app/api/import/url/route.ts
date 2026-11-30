import { z } from "zod";
import { ApiError, route } from "@/lib/api/route";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { matchExternalTracks } from "@/services/platforms/match-response";
import { findLinkSource } from "@/services/platforms/playlist-sources";

export const POST = route(
  {
    label: "POST /api/import/url",
    auth: "user",
    rateLimit: RATE_LIMIT_POLICIES.importUrl,
    rateLimitMessage: "Too many requests. Please slow down.",
    body: z.object({
      url: z.string({ error: "Missing url" }).min(1, "Missing url"),
    }),
    failure: "Failed to import playlist",
  },
  async ({ user, body }) => {
    const found = findLinkSource(body.url);
    const link = found?.source.link;
    if (!found || !link) throw new ApiError(400, "invalid_url");

    let ctx = {};
    if (link.needsAuth) {
      const auth = await found.source.authState(user.id);
      if (auth.state === "unavailable") throw new ApiError(503, auth.reason);
      if (auth.state !== "ready")
        throw new ApiError(401, link.connectRequiredCode ?? "reauth_required");
      ctx = auth.ctx;
    }

    const { name, tracks } = await link.read(ctx, found.playlistId);
    return { ...(await matchExternalTracks(tracks)), playlistName: name };
  },
);
