import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { ListService } from "@/lib/services/list";

export const DELETE = route(
  {
    label: "DELETE /api/lists/[id]/songs/[songId]",
    auth: "user",
    params: z.object({ id: z.string(), songId: z.string() }),
    failure: "Failed to remove song from list",
  },
  async ({ user, params: { id: listId, songId } }) => {
    const success = await ListService.removeSongFromList(listId, songId, user.id);

    if (!success) throw new ApiError(404, "List not found");

    return { success: true };
  },
);
