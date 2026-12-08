import { route } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { playsImportBody } from "@/lib/api/gameplay-schemas";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { importPlays, listPlays } from "@/lib/services/gameplay";

/** Body: plays read from YARG's scores.db in the browser. Already saved ones are skipped. */
export const POST = route(
  {
    label: "POST /api/gameplay/events/[id]/plays",
    auth: { role: "moderator" },
    rateLimit: RATE_LIMIT_POLICIES.gameplayUpload,
    params: idParams,
    body: playsImportBody,
    failure: "Failed to import the plays",
  },
  async ({ params, body }) => {
    const result = await importPlays(params.id, body.plays);
    return { ...result, plays: await listPlays(params.id) };
  },
);
