import { z } from "zod";
import { route } from "@/lib/api/route";
import { ListService } from "@/lib/services/list";
import { MAX_LIST_IDS } from "@/lib/validation";

const MIN_COUNT_ERROR = "minCount must be at least 1";

export const POST = route(
  {
    label: "POST /api/intersection",
    auth: "user",
    body: z
      .object({
        myListIds: z.array(z.string()).default([]),
        publicListIds: z.array(z.string()).default([]),
        minCount: z.number({ error: MIN_COUNT_ERROR }).min(1, MIN_COUNT_ERROR).default(1),
        installationId: z.string().nullish(),
      })
      .refine((b) => b.myListIds.length + b.publicListIds.length > 0, "At least one list is required")
      .refine(
        (b) => b.myListIds.length + b.publicListIds.length <= MAX_LIST_IDS,
        `Too many lists. Maximum ${MAX_LIST_IDS} per request.`,
      ),
    failure: "Failed to compute intersection",
  },
  async ({ user, body }) => {
    const allListIds = [...body.myListIds, ...body.publicListIds];
    const songs = await ListService.getIntersectionSongs(allListIds, body.minCount, user.id, body.installationId ?? null);
    return { songs, total: songs.length };
  },
);
