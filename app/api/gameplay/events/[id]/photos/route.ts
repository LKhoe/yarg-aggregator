import { z } from "zod";
import { route } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { readRawBody } from "@/lib/api/raw-body";
import { MAX_PHOTO_BYTES } from "@/lib/gameplay";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { uploadPhoto } from "@/lib/services/gameplay";

/** Body: the image bytes (already resized by the browser). */
export const POST = route(
  {
    label: "POST /api/gameplay/events/[id]/photos",
    auth: { role: "moderator" },
    rateLimit: RATE_LIMIT_POLICIES.gameplayUpload,
    params: idParams,
    query: z.object({ caption: z.string().trim().max(500).optional() }),
    failure: "Failed to upload the photo",
  },
  async ({ request, user, params, query }) => {
    const body = await readRawBody(request, MAX_PHOTO_BYTES);
    return uploadPhoto(params.id, user.id, body, query.caption || null);
  },
);
