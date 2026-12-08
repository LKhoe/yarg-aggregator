import { z } from "zod";
import { route } from "@/lib/api/route";
import { deletePlay } from "@/lib/services/gameplay";

export const DELETE = route(
  {
    label: "DELETE /api/gameplay/events/[id]/plays/[playId]",
    auth: { role: "moderator" },
    params: z.object({ id: z.string(), playId: z.string() }),
    failure: "Failed to remove the play",
  },
  async ({ params }) => {
    await deletePlay(params.id, params.playId);
    return { success: true };
  },
);
