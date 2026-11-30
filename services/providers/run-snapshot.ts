import type { ProviderFetchRun } from "@/lib/db/schema";
import type { FetchRunSnapshot } from "@/types";

const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null);

/** Snapshot for a run that has no live state in Redis (old run, or just queued) */
export function snapshotFromRow(row: ProviderFetchRun): FetchRunSnapshot {
  const done = !["queued", "running"].includes(row.status);
  return {
    runId: row.id,
    source: row.source,
    mode: row.mode,
    status: row.status,
    phase: row.status === "queued" ? "queued" : done ? "done" : "fetching",
    startedAt: iso(row.startedAt),
    finishedAt: iso(row.finishedAt),
    cutoff: iso(row.cutoff),
    currentPage: row.currentPage || null,
    totalPages: row.totalPages,
    pageMap: row.pageMap,
    songsFetched: row.songsFetched,
    stats: { added: row.added, updated: row.updated, ignored: row.ignored },
    parseIssues: row.parseIssues,
    gaps: (row.gaps ?? []).filter((g) => !g.pending),
    wait: null,
    paceMs: 0,
    log: [],
    error: row.error,
    ...(done
      ? {
          details: {
            added: [],
            updated: [],
            ignored: {},
            issues: row.issues ?? [],
            truncated: false,
          },
        }
      : {}),
  };
}
