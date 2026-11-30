// Re-keys stored songs with the current `songKey` and merges the songs that end up sharing a key.
// The plan is pure; `applyRekey` runs it inside the caller's transaction (scripts/dedupe-names.ts).

import type { Queryable } from "@/services/names/merge-apply";
import { songKey } from "./normalize";

export interface StoredSong {
  id: string;
  key: string;
  title: string;
  /** The stored artist row's name (the same name an alias points new spellings to). */
  artistName: string;
  instruments: number;
  year: number | null;
  albumId: string | null;
  genreId: string | null;
  albumImageUrl: string | null;
  vocalParts: number | null;
  createdAt: Date;
}

const FILLABLE = ["year", "albumId", "genreId", "albumImageUrl", "vocalParts"] as const;
type Fill = Partial<Pick<StoredSong, (typeof FILLABLE)[number]>>;

export interface SongMerge {
  key: string;
  keepId: string;
  loserIds: string[];
  /** Metadata the kept song lacks and a merged one has. */
  fill: Fill;
  titles: string[];
}

export interface RekeyPlan {
  merges: SongMerge[];
  /** Kept songs whose stored key changes. */
  keyUpdates: { id: string; key: string }[];
}

const metadata = (s: StoredSong) => FILLABLE.filter((f) => s[f] !== null).length;

/** Same preference as the pipeline: more instruments, then more metadata, then the oldest. */
const better = (a: StoredSong, b: StoredSong) =>
  b.instruments - a.instruments ||
  metadata(b) - metadata(a) ||
  a.createdAt.getTime() - b.createdAt.getTime() ||
  a.id.localeCompare(b.id);

export function planRekey(songs: StoredSong[]): RekeyPlan {
  const byKey = new Map<string, StoredSong[]>();
  for (const s of songs) {
    const key = songKey(s.title, s.artistName);
    const list = byKey.get(key);
    if (list) list.push(s);
    else byKey.set(key, [s]);
  }

  const merges: SongMerge[] = [];
  const keyUpdates: RekeyPlan["keyUpdates"] = [];
  for (const [key, members] of byKey) {
    const [keep, ...losers] = [...members].sort(better);
    if (losers.length > 0) {
      const fill: Fill = {};
      for (const f of FILLABLE) {
        if (keep[f] !== null) continue;
        const donor = losers.find((l) => l[f] !== null);
        if (donor) Object.assign(fill, { [f]: donor[f] });
      }
      merges.push({ key, keepId: keep.id, loserIds: losers.map((l) => l.id), fill, titles: members.map((m) => m.title) });
    }
    if (keep.key !== key) keyUpdates.push({ id: keep.id, key });
  }
  return { merges, keyUpdates };
}

export interface RekeyReport {
  songs: number;
  merged: number;
  keysChanged: number;
  plan: RekeyPlan;
}

export async function loadStoredSongs(db: Queryable): Promise<StoredSong[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    `SELECT s.id, s.key, s.title, a.name AS artist_name,
            (s.diff_guitar IS NOT NULL)::int + (s.diff_bass IS NOT NULL)::int + (s.diff_drums IS NOT NULL)::int
              + (s.diff_keys IS NOT NULL)::int + (s.diff_vocals IS NOT NULL)::int AS instruments,
            s.year, s.album_id, s.genre_id, s.album_image_url, s.vocal_parts, s.created_at
       FROM song s JOIN artist a ON a.id = s.artist_id`,
  );
  return rows.map((r) => ({
    id: r.id as string,
    key: r.key as string,
    title: r.title as string,
    artistName: r.artist_name as string,
    instruments: Number(r.instruments),
    year: r.year as number | null,
    albumId: r.album_id as string | null,
    genreId: r.genre_id as string | null,
    albumImageUrl: r.album_image_url as string | null,
    vocalParts: r.vocal_parts as number | null,
    createdAt: new Date(r.created_at as string),
  }));
}

/** Rows that point at a song and are unique per (owner, song) in practice. */
const CHILDREN = [
  { table: "download_url", owner: "url" },
  { table: "song_list_item", owner: "list_id" },
  { table: "installation_song", owner: "installation_id" },
] as const;

export async function applyRekey(db: Queryable): Promise<RekeyReport> {
  const songs = await loadStoredSongs(db);
  const plan = planRekey(songs);

  const pairs = plan.merges.flatMap((m) => m.loserIds.map((loser) => ({ loser, keep: m.keepId })));
  if (pairs.length > 0) {
    const losers = pairs.map((p) => p.loser);
    const keeps = pairs.map((p) => p.keep);
    for (const { table, owner } of CHILDREN) {
      // Move the merged songs' links to the kept song, then drop the duplicates that creates.
      await db.query(
        `UPDATE ${table} c SET song_id = m.keep
           FROM (SELECT unnest($1::text[]) AS loser, unnest($2::text[]) AS keep) m
          WHERE c.song_id = m.loser`,
        [losers, keeps],
      );
      await db.query(
        `DELETE FROM ${table} a USING ${table} b
          WHERE a.song_id = b.song_id AND a.${owner} = b.${owner} AND a.id > b.id
            AND a.song_id = ANY($1::text[])`,
        [[...new Set(keeps)]],
      );
    }

    for (const m of plan.merges) {
      if (Object.keys(m.fill).length === 0) continue;
      await db.query(
        `UPDATE song SET year = COALESCE(year, $2), album_id = COALESCE(album_id, $3), genre_id = COALESCE(genre_id, $4),
                album_image_url = COALESCE(album_image_url, $5), vocal_parts = COALESCE(vocal_parts, $6)
          WHERE id = $1`,
        [m.keepId, m.fill.year ?? null, m.fill.albumId ?? null, m.fill.genreId ?? null, m.fill.albumImageUrl ?? null, m.fill.vocalParts ?? null],
      );
    }
    await db.query("DELETE FROM song WHERE id = ANY($1::text[])", [losers]);
  }

  if (plan.keyUpdates.length > 0) {
    const ids = plan.keyUpdates.map((u) => u.id);
    // Two steps so keys that swap between songs never trip the unique index.
    await db.query(`UPDATE song SET key = '\u0001' || id WHERE id = ANY($1::text[])`, [ids]);
    await db.query(
      `UPDATE song s SET key = v.key
         FROM (SELECT unnest($1::text[]) AS id, unnest($2::text[]) AS key) v
        WHERE s.id = v.id`,
      [ids, plan.keyUpdates.map((u) => u.key)],
    );
  }

  return { songs: songs.length, merged: pairs.length, keysChanged: plan.keyUpdates.length, plan };
}
