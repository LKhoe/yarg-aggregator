import { route } from "@/lib/api/route";
import { eventBody } from "@/lib/api/gameplay-schemas";
import { createEvent, listEvents } from "@/lib/services/gameplay";

export const GET = route(
  { label: "GET /api/gameplay/events", auth: { role: "moderator" }, failure: "Failed to load events" },
  async () => ({ events: await listEvents() }),
);

export const POST = route(
  { label: "POST /api/gameplay/events", auth: { role: "moderator" }, body: eventBody, failure: "Failed to create event" },
  async ({ user, body }) => ({ event: await createEvent(body, user.id) }),
);
