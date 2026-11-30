// Merges equivalent artists, albums and genres (nameKey levels 1–4 + lossy names with one match),
// fills name_key, re-keys songs with the current songKey (merging songs that then share a key), and
// deletes rows left without songs, then recomputes each artist's origin (services/origin).
// Idempotent: a second run changes nothing.
//
// Runs on every container start (docker-entrypoint.sh, bundled to scripts/dedupe-names.mjs) after the
// migrations. One transaction: all or nothing.
//
//   npx tsx --env-file=.env.local scripts/dedupe-names.ts --dry-run          # report, then roll back
//   npx tsx --env-file=.env.local scripts/dedupe-names.ts --dry-run --report=/tmp/r.json
//
// --dry-run does every write inside the transaction and then rolls it back, so the report is exact
// and nothing is kept. Against the Pi, run it only with --dry-run (the container applies it on start).

import fs from "fs";
import pg from "pg";
import Redis from "ioredis";
import { changed, dedupeTable, deleteOrphans, NAME_TABLES, type TableReport } from "../services/names/merge-apply";
import { applyRekey, type RekeyReport } from "../services/songs/rekey";
import { refreshOrigins, type OriginReport } from "../services/origin/apply";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const reportPath = args.find((a) => a.startsWith("--report="))?.slice("--report=".length);

async function invalidateExploreCache() {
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

function summary(r: TableReport) {
  return `${r.table}: ${r.rows} rows, ${r.groups} groups → ${r.rowsMerged} merged, ${r.songsMoved} songs moved, ` +
    `${r.renamed} renamed, ${r.keysSet} keys set, ${r.orphansDeleted} orphans deleted, ${r.plan.ambiguous.length} ambiguous lossy`;
}

async function main() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  const reports: TableReport[] = [];
  let rekey: RekeyReport;
  let origins: OriginReport;
  try {
    await client.query("BEGIN");
    for (const { table } of NAME_TABLES) reports.push(await dedupeTable(client, table));
    rekey = await applyRekey(client);
    // Song merges can leave an artist/album/genre without songs.
    for (const r of reports) r.orphansDeleted += await deleteOrphans(client, r.table);
    origins = await refreshOrigins(client);
    await client.query(dryRun ? "ROLLBACK" : "COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
    console.error("❌ Name dedupe failed (nothing was changed):", error);
    process.exit(1);
  }
  await client.end();

  console.log(`${dryRun ? "🔎 Dry run (rolled back)" : "✅ Name dedupe"}:`);
  for (const r of reports) {
    console.log(`  ${summary(r)}`);
    for (const g of r.plan.groups.slice(0, dryRun ? 15 : 3)) {
      console.log(`    → ${g.displayName}  ⟵  ${g.names.map((n) => `${n.name} (${n.songs})`).join(" | ")}`);
    }
  }
  console.log(`  song: ${rekey.songs} rows, ${rekey.keysChanged} keys changed, ${rekey.merged} merged`);
  for (const m of rekey.plan.merges.slice(0, dryRun ? 15 : 3)) console.log(`    → ${m.titles.join(" | ")}`);
  console.log(`  origin: ${origins.artists} artists, ${origins.changed} changed, ${origins.br} Brazilian, ${origins.pending} to review`);
  if (reportPath) {
    fs.writeFileSync(reportPath, JSON.stringify({ dryRun, at: new Date().toISOString(), reports, rekey, origins }, null, 2));
    console.log(`  report: ${reportPath}`);
  }

  if (!dryRun && (reports.some(changed) || rekey.merged > 0 || rekey.keysChanged > 0 || origins.changed > 0)) await invalidateExploreCache();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
