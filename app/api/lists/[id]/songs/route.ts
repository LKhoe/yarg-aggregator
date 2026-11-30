import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { ListService } from "@/lib/services/list";

export const POST = route(
  {
    label: "POST /api/lists/[id]/songs",
    auth: "user",
    params: idParams,
    body: z.object({ songId: z.string({ error: "Song ID is required" }).min(1, "Song ID is required") }),
    failure: "Failed to add song to list",
  },
  async ({ user, params: { id: listId }, body: { songId } }) => {
    const item = await ListService.addSongToList(listId, songId, user.id);

    if (!item) throw new ApiError(404, "List not found");

    return { id: item.id, listId: item.listId, songId: item.songId, addedAt: item.addedAt };
  },
);
