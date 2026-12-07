import { route } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { shareBody } from "@/lib/api/gameplay-schemas";
import { disableShare, setShare } from "@/lib/services/gameplay";

// Sharing is the admin's call; moderators manage events and media.
export const PUT = route(
  {
    label: "PUT /api/gameplay/events/[id]/share",
    auth: { role: "admin" },
    params: idParams,
    body: shareBody,
    failure: "Failed to share event",
  },
  async ({ params, body }) => setShare(params.id, body.key, body.newLink),
);

export const DELETE = route(
  { label: "DELETE /api/gameplay/events/[id]/share", auth: { role: "admin" }, params: idParams, failure: "Failed to stop sharing" },
  async ({ params }) => {
    await disableShare(params.id);
    return { success: true };
  },
);
