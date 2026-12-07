import { z } from "zod";
import { route } from "@/lib/api/route";
import { readRawBody } from "@/lib/api/raw-body";
import { PART_SIZE } from "@/lib/gameplay";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { receivePart } from "@/lib/services/gameplay";

/** Body: the bytes of part `n` (1-based), exactly PART_SIZE except the last part. */
export const PUT = route(
  {
    label: "PUT /api/gameplay/media/[id]/parts/[n]",
    auth: { role: "moderator" },
    rateLimit: RATE_LIMIT_POLICIES.gameplayUpload,
    params: z.object({ id: z.string(), n: z.coerce.number().int().min(1).max(10000) }),
    failure: "Failed to upload the part",
  },
  async ({ request, params }) => {
    await receivePart(params.id, params.n, await readRawBody(request, PART_SIZE));
    return { success: true };
  },
);
