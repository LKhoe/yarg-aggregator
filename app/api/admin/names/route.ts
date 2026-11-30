import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { MergeError, NAME_KINDS, NameReviewService } from "@/lib/services/name-review";

const kind = z.enum(NAME_KINDS, { error: "Invalid kind" });
const id = z.string().min(1).max(64);

export const GET = route(
  {
    label: "GET /api/admin/names",
    auth: { role: "admin" },
    query: z.object({ kind }),
    failure: "Failed to load name suggestions",
  },
  async ({ query }) => ({ suggestions: await NameReviewService.suggestions(query.kind) }),
);

export const POST = route(
  {
    label: "POST /api/admin/names",
    auth: { role: "admin" },
    body: z.discriminatedUnion("action", [
      z.object({ action: z.literal("merge"), kind, targetId: id, memberIds: z.array(id).min(1).max(50) }),
      z.object({ action: z.literal("ignore"), kind, signature: z.string().min(1).max(4000) }),
    ]),
    failure: "Failed to update names",
  },
  async ({ user, body }) => {
    if (body.action === "ignore") {
      await NameReviewService.ignore(body.kind, body.signature, user.id);
      return { ok: true };
    }
    try {
      return await NameReviewService.merge(body.kind, body.targetId, body.memberIds, user.id);
    } catch (error) {
      if (error instanceof MergeError) throw new ApiError(400, error.message);
      throw error;
    }
  },
);
