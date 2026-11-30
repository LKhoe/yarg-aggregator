import { z } from "zod";
import { ApiError, route } from "@/lib/api/route";
import { ListService } from "@/lib/services/list";
import { MAX_ARRAY_INPUT } from "@/lib/validation";

export const POST = route(
  {
    label: "POST /api/import/create-list",
    auth: "user",
    body: z.object({
      name: z.string().optional(),
      isPublic: z.boolean().default(true),
      songIds: z
        .array(z.string(), { error: "No songs to import" })
        .min(1, "No songs to import")
        .max(
          MAX_ARRAY_INPUT,
          `Too many songs. Maximum ${MAX_ARRAY_INPUT} per request.`,
        ),
      existingListId: z.string().optional(),
    }),
    failure: "Failed to create list",
  },
  async ({ user, body }) => {
    let listId: string;
    if (body.existingListId) {
      listId = body.existingListId;
    } else {
      if (!body.name || body.name.length < 1 || body.name.length > 50) {
        throw new ApiError(400, "Name must be between 1 and 50 characters");
      }
      listId = (await ListService.createList(user.id, body.name, body.isPublic))
        .id;
    }

    const addedCount = await ListService.addSongsToList(
      listId,
      body.songIds,
      user.id,
    );
    return { listId, addedCount, totalSongs: body.songIds.length };
  },
);
