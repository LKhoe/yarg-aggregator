import { NextRequest, NextResponse } from "next/server";
import { ProviderService } from "@/lib/services/provider";
import { providerQueue } from "@/lib/queue";
import { getAuthenticatedUser, hasPermission } from "@/lib/middleware/auth";
import { getRunControl } from "@/services/providers/run-control-instance";
import { isProviderSource, type ProviderSource } from "@/types";

const INVALID_SOURCE = "Invalid source. Must be enchor or rhythmverse";

async function authorize(request: NextRequest) {
  const authUser = await getAuthenticatedUser(request);
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(authUser.profile.role, "moderator")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}

/**
 * Start a fetch.
 *   { source, mode?: "incremental" | "full" }   new run
 *   { source, action: "retry_gaps" }             re-fetch the failed pages of the latest run
 */
export async function POST(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;

  try {
    const body = await request.json();
    const source = body.source as ProviderSource;
    const action = body.action === "retry_gaps" ? "retry_gaps" : "fetch";
    const mode = body.mode === "full" ? "full" : "incremental";

    if (!isProviderSource(source)) {
      return NextResponse.json({ error: INVALID_SOURCE }, { status: 400 });
    }

    const result = await getRunControl().start(source, action, mode, (job) =>
      providerQueue.add(`${action}-${source}`, job, { removeOnComplete: true, removeOnFail: 50 }),
    );
    if (!result.ok) {
      return result.reason === "already_running"
        ? NextResponse.json({ error: `Provider is already running for ${source}` }, { status: 409 })
        : NextResponse.json(
            { error: "The latest run has no failed pages to retry" },
            { status: 400 },
          );
    }
    return NextResponse.json({
      success: true,
      runId: result.runId,
      message: "Provider fetch started",
    });
  } catch (error) {
    console.error("Error starting provider:", error);
    return NextResponse.json(
      { error: "Failed to start provider" },
      { status: 500 },
    );
  }
}

/** Ask the running (or queued) fetch of a source to stop; it stops between requests */
export async function DELETE(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;

  try {
    const body = await request.json();
    const source = body.source as ProviderSource;

    if (!isProviderSource(source)) {
      return NextResponse.json({ error: INVALID_SOURCE }, { status: 400 });
    }

    const result = await getRunControl().stop(source);
    if (!result.ok) {
      return NextResponse.json(
        { error: `Provider is not running for ${source}` },
        { status: 400 },
      );
    }

    return NextResponse.json({
      success: true,
      message: `Stopping ${source}; the current request finishes first`,
    });
  } catch (error) {
    console.error("Error stopping provider:", error);
    return NextResponse.json(
      { error: "Failed to stop provider" },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  const denied = await authorize(request);
  if (denied) return denied;

  try {
    const control = getRunControl();
    const providers = await ProviderService.getAll();
    const enriched = await Promise.all(
      providers.map(async (provider) => ({
        ...provider,
        ...(await control.status(provider.name)),
      })),
    );
    return NextResponse.json(enriched);
  } catch (error) {
    console.error("Error getting provider status:", error);
    return NextResponse.json(
      { error: "Failed to get provider status" },
      { status: 500 },
    );
  }
}
