import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { eventBody } from "@/lib/api/gameplay-schemas";
import { adminEventView, deleteEvent, getEvent, listMedia, listPlays, updateEvent } from "@/lib/services/gameplay";

export const GET = route(
  { label: "GET /api/gameplay/events/[id]", auth: { role: "moderator" }, params: idParams, failure: "Failed to load event" },
  async ({ params }) => {
    const event = await getEvent(params.id);
    if (!event) throw new ApiError(404, "Event not found");
    const [media, plays] = await Promise.all([listMedia(event.id), listPlays(event.id)]);
    return { event: adminEventView(event), media, plays };
  },
);

export const PATCH = route(
  {
    label: "PATCH /api/gameplay/events/[id]",
    auth: { role: "moderator" },
    params: idParams,
    body: eventBody,
    failure: "Failed to update event",
  },
  async ({ params, body }) => ({ event: await updateEvent(params.id, body) }),
);

export const DELETE = route(
  { label: "DELETE /api/gameplay/events/[id]", auth: { role: "moderator" }, params: idParams, failure: "Failed to delete event" },
  async ({ params }) => {
    await deleteEvent(params.id);
    return { success: true };
  },
);
