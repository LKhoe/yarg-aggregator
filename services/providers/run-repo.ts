import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { providerFetchRun, type ProviderFetchRun } from "@/lib/db/schema";
import { ProviderService } from "@/lib/services/provider";
import type { RunRepo, RunRow } from "./run-control";
import { snapshotFromRow } from "./run-snapshot";

const toRunRow = (row: ProviderFetchRun): RunRow => ({
  id: row.id,
  status: row.status,
  gaps: row.gaps ?? [],
  snapshot: snapshotFromRow(row),
});

export function createDbRunRepo(): RunRepo {
  return {
    async hasActiveRun(source) {
      const active = await db
        .select({ id: providerFetchRun.id })
        .from(providerFetchRun)
        .where(
          and(
            eq(providerFetchRun.source, source),
            inArray(providerFetchRun.status, ["queued", "running"]),
          ),
        )
        .limit(1);
      return active.length > 0;
    },
    async latest(source) {
      const [row] = await db
        .select()
        .from(providerFetchRun)
        .where(eq(providerFetchRun.source, source))
        .orderBy(desc(providerFetchRun.createdAt))
        .limit(1);
      return row ? toRunRow(row) : null;
    },
    async create(source, mode) {
      await ProviderService.findOrCreate(source);
      const [run] = await db
        .insert(providerFetchRun)
        .values({ source, mode, status: "queued" })
        .returning();
      return toRunRow(run);
    },
    async markQueueFailed(runId) {
      await db
        .update(providerFetchRun)
        .set({ status: "failed", error: "Could not be queued", finishedAt: new Date() })
        .where(eq(providerFetchRun.id, runId));
    },
  };
}
