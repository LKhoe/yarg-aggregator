import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { ORIGIN_FILTERS, OriginError, OriginService } from "@/lib/services/origin";

export const GET = route(
  {
    label: "GET /api/admin/origins",
    auth: { role: "admin" },
    query: z.object({
      filter: z.enum(ORIGIN_FILTERS, { error: "Invalid filter" }),
      q: z.string().trim().max(100).optional(),
    }),
    failure: "Failed to load artist origins",
  },
  async ({ query }) => ({ artists: await OriginService.list(query.filter, query.q || undefined) }),
);

export const POST = route(
  {
    label: "POST /api/admin/origins",
    auth: { role: "admin" },
    body: z.object({
      artistId: z.string().min(1).max(64),
      // null = forget the decision and let the detector decide again
      origin: z.enum(["br", "not_br"]).nullable(),
    }),
    failure: "Failed to save the artist origin",
  },
  async ({ user, body }) => {
    try {
      return await OriginService.decide(body.artistId, body.origin, user.id);
    } catch (error) {
      if (error instanceof OriginError) throw new ApiError(404, error.message);
      throw error;
    }
  },
);
