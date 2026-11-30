import { ProviderService } from "@/lib/services/provider";
import { db } from "@/lib/db";
import { downloadUrl } from "@/lib/db/schema";
import { countDistinct } from "drizzle-orm";
import { getRunControl } from "@/services/providers/run-control-instance";
import type { ProviderInitEvent, ProviderStreamMessage } from "@/types";
import { NextRequest } from "next/server";
import { getAuthenticatedUser, hasPermission } from "@/lib/middleware/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authUser = await getAuthenticatedUser(request);
  if (!authUser) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!hasPermission(authUser.profile.role, "moderator")) {
    return new Response("Forbidden", { status: 403 });
  }

  const encoder = new TextEncoder();

  const control = getRunControl();
  let unsubscribe: (() => void) | null = null;

  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      try {
        // Initial state: live run snapshot (Redis, else the latest run in the DB) + counts
        const providers = await ProviderService.getAll();
        const initialState: ProviderInitEvent["providers"] = {};

        // Get song counts per source
        const songCounts = await db
          .select({
            source: downloadUrl.source,
            count: countDistinct(downloadUrl.songId),
          })
          .from(downloadUrl)
          .groupBy(downloadUrl.source);
        const countMap: Record<string, number> = {};
        for (const row of songCounts) {
          countMap[row.source] = row.count;
        }

        for (const p of providers) {
          initialState[p.name] = {
            name: p.name,
            ...(await control.status(p.name)),
            lastSuccessfulFetch: p.lastSuccessfulFetch?.toISOString() ?? null,
            songCount: countMap[p.name] ?? 0,
          };
        }

        const send = (message: ProviderStreamMessage) =>
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(message)}\n\n`));
        send({ type: "init", providers: initialState });

        // Subscribe to provider events
        unsubscribe = await control.subscribe((event) => {
          try {
            send(event);
          } catch {
            // Stream closed, will be cleaned up by cancel
          }
        });

        // Send heartbeat every 30s to keep connection alive
        heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(":heartbeat\n\n"));
          } catch {
            if (heartbeat) clearInterval(heartbeat);
          }
        }, 30_000);
      } catch (error) {
        console.error("SSE init error:", error);
        if (heartbeat) clearInterval(heartbeat);
        unsubscribe?.();
        controller.close();
      }
    },
    cancel() {
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
