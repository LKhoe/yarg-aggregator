import { route } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { mediaPatchBody } from "@/lib/api/gameplay-schemas";
import { deleteMedia, updateMedia } from "@/lib/services/gameplay";

export const PATCH = route(
  {
    label: "PATCH /api/gameplay/media/[id]",
    auth: { role: "moderator" },
    params: idParams,
    body: mediaPatchBody,
    failure: "Failed to update media",
  },
  async ({ params, body }) => {
    await updateMedia(params.id, body);
    return { success: true };
  },
);

/** Also cancels an unfinished upload. */
export const DELETE = route(
  { label: "DELETE /api/gameplay/media/[id]", auth: { role: "moderator" }, params: idParams, failure: "Failed to delete media" },
  async ({ params }) => {
    await deleteMedia(params.id);
    return { success: true };
  },
);
