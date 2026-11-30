import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { providerSource } from "@/lib/api/schemas";
import { ProviderService } from "@/lib/services/provider";
import { providerQueue } from "@/lib/queue";
import { getRunControl } from "@/services/providers/run-control-instance";

/**
 * Start a fetch.
 *   { source, mode?: "incremental" | "full" }   new run
 *   { source, action: "retry_gaps" }             re-fetch the failed pages of the latest run
 */
export const POST = route(
  {
    label: "POST /api/providers",
    auth: { role: "moderator" },
    body: z.object({
      source: providerSource,
      // Anything else than the exact values falls back to the default
      action: z.unknown().optional().transform((a) => (a === "retry_gaps" ? ("retry_gaps" as const) : ("fetch" as const))),
      mode: z.unknown().optional().transform((m) => (m === "full" ? ("full" as const) : ("incremental" as const))),
    }),
    failure: "Failed to start provider",
  },
  async ({ body: { source, action, mode } }) => {
    const result = await getRunControl().start(source, action, mode, (job) =>
      providerQueue.add(`${action}-${source}`, job, { removeOnComplete: true, removeOnFail: 50 }),
    );
    if (!result.ok) {
      throw result.reason === "already_running"
        ? new ApiError(409, `Provider is already running for ${source}`)
        : new ApiError(400, "The latest run has no failed pages to retry");
    }
    return { success: true, runId: result.runId, message: "Provider fetch started" };
  },
);

/** Ask the running (or queued) fetch of a source to stop; it stops between requests */
export const DELETE = route(
  {
    label: "DELETE /api/providers",
    auth: { role: "moderator" },
    body: z.object({ source: providerSource }),
    failure: "Failed to stop provider",
  },
  async ({ body: { source } }) => {
    const result = await getRunControl().stop(source);
    if (!result.ok) throw new ApiError(400, `Provider is not running for ${source}`);

    return { success: true, message: `Stopping ${source}; the current request finishes first` };
  },
);

export const GET = route(
  { label: "GET /api/providers", auth: { role: "moderator" }, failure: "Failed to get provider status" },
  async () => {
    const control = getRunControl();
    const providers = await ProviderService.getAll();
    return Promise.all(
      providers.map(async (provider) => ({
        ...provider,
        ...(await control.status(provider.name)),
      })),
    );
  },
);
