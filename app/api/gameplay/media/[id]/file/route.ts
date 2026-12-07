import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { parseRangeHeader } from "@/lib/gameplay";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { getEvent, getMedia } from "@/lib/services/gameplay";
import { canViewEvent } from "@/lib/services/gameplay-access";
import { getObject } from "@/lib/services/storage";

/**
 * Streams a video/photo (or its thumbnail with `?thumb=1`) from the bucket, for staff or for a
 * visitor holding the shared event's access cookie. Supports single byte ranges, which video
 * seeking needs. Unknown and forbidden media both answer 404.
 */
export const GET = route(
  {
    label: "GET /api/gameplay/media/[id]/file",
    auth: "optional",
    rateLimit: RATE_LIMIT_POLICIES.gameplayShareView,
    params: z.object({ id: z.string() }),
    query: z.object({ thumb: z.enum(["1"]).optional() }),
    failure: "Failed to load the file",
  },
  async ({ request, user, params, query }) => {
    const media = await getMedia(params.id);
    const event = media ? await getEvent(media.eventId) : null;
    if (!media || !event || media.status !== "ready" || !canViewEvent(request, user, event)) {
      throw new ApiError(404, "Not found");
    }

    const thumb = query.thumb === "1";
    const key = thumb ? media.thumbKey : media.objectKey;
    if (!key) throw new ApiError(404, "Not found");

    const range = thumb ? null : parseRangeHeader(request.headers.get("range"));
    const object = await getObject(key, range);
    if (object === "unsatisfiable") {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${media.sizeBytes}` } });
    }
    if (!object) throw new ApiError(404, "Not found");

    const headers = new Headers({
      "Content-Type": thumb ? "image/webp" : media.mimeType,
      // Objects never change under a key (a new upload is a new id); private: access depends on the cookie.
      "Cache-Control": "private, max-age=86400",
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    });
    if (object.contentLength !== undefined) headers.set("Content-Length", String(object.contentLength));
    if (object.contentRange) headers.set("Content-Range", object.contentRange);
    return new Response(object.body, { status: object.contentRange ? 206 : 200, headers });
  },
);
