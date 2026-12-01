// The boot-time cleanup shared by scripts/dedupe-names.ts and scripts/repair-lossy-text.ts: merges
// equivalent artists/albums/genres, re-keys songs (merging duplicates), deletes rows left without songs
// and recomputes artist origins. Runs inside the caller's transaction.

import Redis from "ioredis";
import { refreshOrigins, type OriginReport } from "@/services/origin/apply";
import { applyRekey, type RekeyReport } from "@/services/songs/rekey";
import { changed, dedupeTable, deleteOrphans, NAME_TABLES, type Queryable, type TableReport } from "./merge-apply";

export interface DedupeReport {
  reports: TableReport[];
  rekey: RekeyReport;
  origins: OriginReport;
}

export async function dedupeAll(db: Queryable): Promise<DedupeReport> {
  const reports: TableReport[] = [];
  for (const { table } of NAME_TABLES) reports.push(await dedupeTable(db, table));
  const rekey = await applyRekey(db);
  // Song merges can leave an artist/album/genre without songs.
  for (const r of reports) r.orphansDeleted += await deleteOrphans(db, r.table);
  const origins = await refreshOrigins(db);
  return { reports, rekey, origins };
}

export function dedupeChanged({ reports, rekey, origins }: DedupeReport): boolean {
  return reports.some(changed) || rekey.merged > 0 || rekey.keysChanged > 0 || rekey.titlesFixed > 0 || origins.changed > 0;
}

function summary(r: TableReport) {
  return `${r.table}: ${r.rows} rows, ${r.groups} groups → ${r.rowsMerged} merged, ${r.songsMoved} songs moved, ` +
    `${r.renamed} renamed, ${r.keysSet} keys set, ${r.orphansDeleted} orphans deleted, ${r.plan.ambiguous.length} ambiguous lossy`;
}

export function printDedupeReport({ reports, rekey, origins }: DedupeReport, verbose: boolean) {
  for (const r of reports) {
    console.log(`  ${summary(r)}`);
    for (const g of r.plan.groups.slice(0, verbose ? 15 : 3)) {
      console.log(`    → ${g.displayName}  ⟵  ${g.names.map((n) => `${n.name} (${n.songs})`).join(" | ")}`);
    }
  }
  console.log(
    `  song: ${rekey.songs} rows, ${rekey.keysChanged} keys changed, ${rekey.merged} merged, ${rekey.titlesFixed} titles fixed`,
  );
  for (const m of rekey.plan.merges.slice(0, verbose ? 15 : 3)) console.log(`    → ${m.titles.join(" | ")}`);
  console.log(`  origin: ${origins.artists} artists, ${origins.changed} changed, ${origins.br} Brazilian, ${origins.pending} to review`);
}

export async function invalidateExploreCache() {
  // Same key as lib/explore-cache.ts (EXPLORE_GEN_KEY) under the app's Redis prefix.
  const redis = new Redis({
    host: process.env.REDIS_HOST || "localhost",
    port: Number(process.env.REDIS_PORT || 6379),
    username: process.env.REDIS_USERNAME || undefined,
    password: process.env.REDIS_PASSWORD || undefined,
    keyPrefix: process.env.REDIS_KEY_PREFIX || "",
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 3000,
  });
  redis.on("error", () => {}); // reported once below
  try {
    await redis.connect();
    await redis.incr("explore:gen");
  } catch (error) {
    console.warn("⚠️  Could not invalidate the /explore cache:", (error as Error).message);
  } finally {
    redis.disconnect();
  }
}
