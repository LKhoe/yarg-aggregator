import { route } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { completeVideoUpload } from "@/lib/services/gameplay";

export const POST = route(
  { label: "POST /api/gameplay/media/[id]/complete", auth: { role: "moderator" }, params: idParams, failure: "Failed to finish the upload" },
  async ({ params }) => {
    await completeVideoUpload(params.id);
    return { success: true };
  },
);
