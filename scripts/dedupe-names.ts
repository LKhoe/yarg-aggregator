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
import { dedupeAll, dedupeChanged, invalidateExploreCache, printDedupeReport, type DedupeReport } from "../services/names/dedupe-all";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const reportPath = args.find((a) => a.startsWith("--report="))?.slice("--report=".length);

async function main() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  let report: DedupeReport;
  try {
    await client.query("BEGIN");
    report = await dedupeAll(client);
    await client.query(dryRun ? "ROLLBACK" : "COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
    console.error("❌ Name dedupe failed (nothing was changed):", error);
    process.exit(1);
  }
  await client.end();

  console.log(`${dryRun ? "🔎 Dry run (rolled back)" : "✅ Name dedupe"}:`);
  printDedupeReport(report, dryRun);
  if (reportPath) {
    fs.writeFileSync(reportPath, JSON.stringify({ dryRun, at: new Date().toISOString(), ...report }, null, 2));
    console.log(`  report: ${reportPath}`);
  }

  if (!dryRun && dedupeChanged(report)) await invalidateExploreCache();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
