// One-off repair of Rhythmverse songs saved with characters lost upstream ("N?o Deixo N?o").
//
// Rhythmverse's `file.*` fields (the uploaded chart's metadata) sometimes lost their non-ASCII
// characters, while the song record (`data.*`) kept them; the adapter now prefers the clean one
// (`preferUnlossy`). This script fixes what was saved before: for each stored song whose title, artist
// or album looks lossy and that has a Rhythmverse link, it looks the entry up on Rhythmverse (search by
// the clean part of the title, then of the artist; ~1 request/s), matches it by download link, and
// takes the clean spelling. Then the boot cleanup (dedupeAll) re-keys and merges the duplicates. One
// transaction: all or nothing. Songs whose Rhythmverse record is lossy too are reported and left alone.
//
//   npx tsx --env-file=.env.local scripts/repair-lossy-text.ts --dry-run   # report, then roll back
//   docker exec yarg-aggregator node scripts/repair-lossy-text.mjs --dry-run
//   docker exec yarg-aggregator node scripts/repair-lossy-text.mjs         # apply

import { randomUUID } from "crypto";
import pg from "pg";
import { dedupeAll, dedupeChanged, invalidateExploreCache, printDedupeReport } from "../services/names/dedupe-all";
import { canonicalName, nameKey, preferUnlossy } from "../services/names/name-key";
import { parseRhythmverseSong, type RhythmVerseSongEntry } from "../services/providers/rhythmverse";

const SEARCH_URL = "https://rhythmverse.co/api/yarg/songfiles/search/live";
const PAGE_SIZE = 100;
const MAX_PAGES = 3;
const PAUSE_MS = 1200;

const dryRun = process.argv.includes("--dry-run");

// U+FFFD anywhere; "?" before a letter/digit ("N?o", "?Corre"); "??" after one ("D??a"). A lone "?" after a
// word ("Why?") is too often real. Artist names: any "?" ("Man?"), they rarely have a real one.
const SUSPICIOUS = "�|\\?[[:alnum:]]|[[:alnum:]]\\?\\?";

interface Target {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  albumId: string | null;
  albumName: string | null;
  url: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Longest run of text without lost characters, trimmed of punctuation (the search needs a substring). */
function searchText(text: string): string | null {
  const best = text
    .split(/[?�]+/)
    .map((s) => s.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, ""))
    .sort((a, b) => b.length - a.length)[0];
  return best && best.length >= 3 ? best : null;
}

const cache = new Map<string, RhythmVerseSongEntry[]>();

async function search(text: string): Promise<RhythmVerseSongEntry[]> {
  const cached = cache.get(text);
  if (cached) return cached;
  const entries: RhythmVerseSongEntry[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    await sleep(PAUSE_MS);
    const body = new URLSearchParams({ text, data_type: "full", page: String(page), records: String(PAGE_SIZE) });
    const res = await fetch(SEARCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0",
        "X-Requested-With": "XMLHttpRequest",
      },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Rhythmverse search "${text}" failed: HTTP ${res.status}`);
    const json = (await res.json()) as { status?: string; data?: { songs?: unknown; records?: { total_filtered?: number } } };
    if (json.status !== "success") throw new Error(`Rhythmverse search "${text}" returned status ${json.status}`);
    const songs = Array.isArray(json.data?.songs) ? (json.data.songs as RhythmVerseSongEntry[]) : [];
    entries.push(...songs);
    if (songs.length < PAGE_SIZE || entries.length >= Number(json.data?.records?.total_filtered ?? 0)) break;
  }
  cache.set(text, entries);
  return entries;
}

async function findEntry(t: Target): Promise<RhythmVerseSongEntry | null> {
  const queries = [searchText(t.title), searchText(t.artistName)].filter((q): q is string => q !== null);
  for (const q of new Set(queries)) {
    const match = (await search(q)).find((e) => e?.file?.download_page_url_full === t.url);
    if (match) return match;
  }
  return null;
}

/** Id of the artist/album row for `name` (by name_key, like the pipeline), created when missing. */
async function rowFor(db: pg.Client, table: "artist" | "album", name: string): Promise<string> {
  const display = canonicalName(name);
  const key = nameKey(display);
  const found = await db.query<{ id: string }>(
    `SELECT id FROM ${table} WHERE name_key = $1 OR name = $2 ORDER BY (name_key = $1) DESC LIMIT 1`,
    [key, display],
  );
  if (found.rows[0]) return found.rows[0].id;
  const id = randomUUID();
  await db.query(`INSERT INTO ${table} (id, name, name_key) VALUES ($1, $2, $3)`, [id, display, key]);
  return id;
}

async function main() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();

  const { rows } = await db.query<Target>(
    `SELECT DISTINCT ON (s.id) s.id, s.title, a.id AS "artistId", a.name AS "artistName",
            al.id AS "albumId", al.name AS "albumName", d.url
       FROM song s
       JOIN artist a ON a.id = s.artist_id
       LEFT JOIN album al ON al.id = s.album_id
       JOIN download_url d ON d.song_id = s.id AND d.source = 'rhythmverse'
      WHERE s.title ~ $1 OR a.name ~ '[?�]' OR al.name ~ $1
      ORDER BY s.id, d.url`,
    [SUSPICIOUS],
  );
  console.log(`🔎 ${rows.length} Rhythmverse songs look lossy; looking them up (~1 request/s)…`);

  const fixes: { target: Target; title: string; artist: string; album: string | null }[] = [];
  const unchanged: string[] = [];
  const notFound: string[] = [];
  for (const t of rows) {
    const label = `${t.title} | ${t.artistName} | ${t.albumName ?? ""}`;
    const entry = await findEntry(t);
    if (!entry) {
      notFound.push(label);
      continue;
    }
    const clean = parseRhythmverseSong(entry);
    const title = preferUnlossy(t.title, clean.name);
    const artist = preferUnlossy(t.artistName, clean.artist);
    const album = t.albumName === null ? null : preferUnlossy(t.albumName, clean.album);
    if (title === t.title && artist === t.artistName && album === t.albumName) unchanged.push(label);
    else fixes.push({ target: t, title, artist, album });
  }

  let report;
  try {
    await db.query("BEGIN");
    for (const f of fixes) {
      const artistId = f.artist === f.target.artistName ? f.target.artistId : await rowFor(db, "artist", f.artist);
      const albumId =
        f.album === null || f.album === f.target.albumName ? f.target.albumId : await rowFor(db, "album", f.album);
      await db.query("UPDATE song SET title = $2, artist_id = $3, album_id = $4 WHERE id = $1", [
        f.target.id,
        canonicalName(f.title),
        artistId,
        albumId,
      ]);
    }
    report = await dedupeAll(db);
    await db.query(dryRun ? "ROLLBACK" : "COMMIT");
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    await db.end();
    console.error("❌ Repair failed (nothing was changed):", error);
    process.exit(1);
  }
  await db.end();

  console.log(`${dryRun ? "🔎 Dry run (rolled back)" : "✅ Repair applied"}: ${fixes.length} songs fixed`);
  for (const f of fixes) {
    const t = f.target;
    console.log(`  ✔ ${t.title} | ${t.artistName} | ${t.albumName ?? ""}\n      → ${f.title} | ${f.artist} | ${f.album ?? ""}`);
  }
  console.log(`  ${unchanged.length} left as they are (Rhythmverse has no clean spelling either):`);
  for (const l of unchanged) console.log(`    · ${l}`);
  console.log(`  ${notFound.length} not found on Rhythmverse by search:`);
  for (const l of notFound) console.log(`    ? ${l}`);
  console.log("  Cleanup:");
  printDedupeReport(report, dryRun);

  if (!dryRun && dedupeChanged(report)) await invalidateExploreCache();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
