import { route } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { videoUploadBody } from "@/lib/api/gameplay-schemas";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { startVideoUpload } from "@/lib/services/gameplay";

/** Starts a video upload; the parts follow on /api/gameplay/media/[id]/parts/[n]. */
export const POST = route(
  {
    label: "POST /api/gameplay/events/[id]/videos",
    auth: { role: "moderator" },
    rateLimit: RATE_LIMIT_POLICIES.gameplayUpload,
    params: idParams,
    body: videoUploadBody,
    failure: "Failed to start the upload",
  },
  async ({ user, params, body }) => startVideoUpload(params.id, user.id, body),
);
