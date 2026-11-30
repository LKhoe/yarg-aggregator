import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { route } from "@/lib/api/route";
import { providerSource } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { providerFetchRun } from "@/lib/db/schema";
import type { FetchRunSummary } from "@/types";

/** Recent fetch runs of a source: GET /api/providers/runs?source=enchor&limit=10 */
export const GET = route(
  {
    label: "GET /api/providers/runs",
    auth: { role: "moderator" },
    query: z.object({
      source: providerSource,
      limit: z
        .string()
        .optional()
        .transform((v) => {
          const n = Number(v ?? "");
          return Number.isFinite(n) && n > 0 ? Math.min(50, n) : 10;
        }),
    }),
    failure: "Failed to list fetch runs",
  },
  async ({ query: { source, limit } }) => {
    const rows = await db
      .select()
      .from(providerFetchRun)
      .where(eq(providerFetchRun.source, source))
      .orderBy(desc(providerFetchRun.createdAt))
      .limit(limit);

    const runs: FetchRunSummary[] = rows.map((row) => ({
      id: row.id,
      source: row.source,
      mode: row.mode,
      status: row.status,
      startedAt: row.startedAt?.toISOString() ?? null,
      finishedAt: row.finishedAt?.toISOString() ?? null,
      songsFetched: row.songsFetched,
      added: row.added,
      updated: row.updated,
      ignored: row.ignored,
      parseIssues: row.parseIssues,
      failedPages: row.gaps.filter((g) => !g.pending).length,
      error: row.error,
    }));

    return runs;
  },
);
