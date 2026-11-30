// Fills artist.origin / artist.origin_source: a decision in artist_origin_decision (admin or initial
// guess, by name_key) wins, otherwise the detector. Runs on container start (scripts/dedupe-names.ts,
// inside its transaction) and after each fetch run for the artists it touched.
// Every value is a bound parameter.

import type { Queryable } from "@/services/names/merge-apply";
import { nameKey } from "../names/name-key";
import { detectOrigin, type DetectedOrigin, type OriginSong } from "./detect";

export interface OriginReport {
  artists: number;
  changed: number;
  br: number;
  pending: number;
}

type Decision = { origin: string; source: string };

export async function loadDecisions(db: Queryable, keys?: string[]): Promise<Map<string, Decision>> {
  const { rows } = await db.query<{ name_key: string; origin: string; source: string }>(
    keys
      ? "SELECT name_key, origin, source FROM artist_origin_decision WHERE name_key = ANY($1::text[])"
      : "SELECT name_key, origin, source FROM artist_origin_decision",
    keys ? [keys] : [],
  );
  return new Map(rows.map((r) => [r.name_key, { origin: r.origin, source: r.source }]));
}

/** Songs (title, album, genre) of the given artists, or of all of them. */
export async function loadArtistSongs(db: Queryable, artistIds?: string[]): Promise<Map<string, OriginSong[]>> {
  const { rows } = await db.query<{ artist_id: string; title: string; album: string | null; genre: string | null }>(
    `SELECT s.artist_id, s.title, al.name AS album, g.name AS genre
       FROM song s
       LEFT JOIN album al ON al.id = s.album_id
       LEFT JOIN genre g ON g.id = s.genre_id
      ${artistIds ? "WHERE s.artist_id = ANY($1::text[])" : ""}`,
    artistIds ? [artistIds] : [],
  );
  const out = new Map<string, OriginSong[]>();
  for (const r of rows) {
    const list = out.get(r.artist_id);
    const item = { title: r.title, album: r.album, genre: r.genre };
    if (list) list.push(item);
    else out.set(r.artist_id, [item]);
  }
  return out;
}

export function resolveOrigin(
  decision: Decision | undefined,
  detected: DetectedOrigin,
): { origin: string | null; source: string | null } {
  if (decision) return { origin: decision.origin, source: decision.source };
  return { origin: detected, source: detected ? "auto" : null };
}

/** Recomputes the origin of `artistIds` (all artists when omitted). Only writes rows that change. */
export async function refreshOrigins(db: Queryable, artistIds?: string[]): Promise<OriginReport> {
  if (artistIds && artistIds.length === 0) return { artists: 0, changed: 0, br: 0, pending: 0 };
  const { rows: artists } = await db.query<{
    id: string;
    name: string;
    name_key: string | null;
    origin: string | null;
    origin_source: string | null;
  }>(
    `SELECT id, name, name_key, origin, origin_source FROM artist
      ${artistIds ? "WHERE id = ANY($1::text[])" : ""}`,
    artistIds ? [artistIds] : [],
  );
  const [decisions, songs] = await Promise.all([
    loadDecisions(db, artistIds ? artists.map((a) => a.name_key ?? nameKey(a.name)) : undefined),
    loadArtistSongs(db, artistIds),
  ]);

  const ids: string[] = [];
  const origins: (string | null)[] = [];
  const sources: (string | null)[] = [];
  let br = 0;
  let pending = 0;
  for (const a of artists) {
    const key = a.name_key ?? nameKey(a.name);
    const decision = decisions.get(key);
    const next = resolveOrigin(decision, decision ? null : detectOrigin(a.name, songs.get(a.id) ?? []).origin);
    if (next.origin === "br") br++;
    if (next.origin === "pending") pending++;
    if (next.origin !== a.origin || next.source !== a.origin_source) {
      ids.push(a.id);
      origins.push(next.origin);
      sources.push(next.source);
    }
  }

  if (ids.length > 0) {
    await db.query(
      `UPDATE artist a SET origin = u.origin, origin_source = u.source
         FROM (SELECT unnest($1::text[]) AS id, unnest($2::text[]) AS origin, unnest($3::text[]) AS source) u
        WHERE a.id = u.id`,
      [ids, origins, sources],
    );
  }
  return { artists: artists.length, changed: ids.length, br, pending };
}
