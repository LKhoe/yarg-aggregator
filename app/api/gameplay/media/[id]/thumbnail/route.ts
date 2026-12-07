import { route } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { readRawBody } from "@/lib/api/raw-body";
import { MAX_THUMB_BYTES } from "@/lib/gameplay";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { setThumbnail } from "@/lib/services/gameplay";

/** Body: a frame of the video as JPEG/PNG/WebP, made by the browser. */
export const PUT = route(
  {
    label: "PUT /api/gameplay/media/[id]/thumbnail",
    auth: { role: "moderator" },
    rateLimit: RATE_LIMIT_POLICIES.gameplayUpload,
    params: idParams,
    failure: "Failed to save the thumbnail",
  },
  async ({ request, params }) => {
    await setThumbnail(params.id, await readRawBody(request, MAX_THUMB_BYTES));
    return { success: true };
  },
);
