// Re-keys stored songs with the current `songKey` and merges the songs that end up sharing a key.
// A song whose title lost characters upstream ("N?o Deixo N?o") also joins the single song of the same
// artist it could have been ("Não Deixo Não"), and a merged song keeps the clean spelling.
// The plan is pure; `applyRekey` runs it inside the caller's transaction (scripts/dedupe-names.ts).

import type { Queryable } from "@/services/names/merge-apply";
import { preferUnlossy } from "@/services/names/name-key";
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
  /** "key" = same songKey; "lossy" = a title with lost characters matched exactly one other song. */
  reason: "key" | "lossy";
}

export interface RekeyPlan {
  merges: SongMerge[];
  /** Kept songs whose stored key changes. */
  keyUpdates: { id: string; key: string }[];
  /** Kept songs whose title had lost characters and a merged song has the clean spelling. */
  titleUpdates: { id: string; title: string }[];
}

const metadata = (s: StoredSong) => FILLABLE.filter((f) => s[f] !== null).length;

/** Same preference as the pipeline: more instruments, then more metadata, then the oldest. */
const better = (a: StoredSong, b: StoredSong) =>
  b.instruments - a.instruments ||
  metadata(b) - metadata(a) ||
  a.createdAt.getTime() - b.createdAt.getTime() ||
  a.id.localeCompare(b.id);

const LOST = /[?\uFFFD]/;

/** The clean spelling of `lossy` among `titles`, if one of them is what it lost characters from. */
function cleanTitle(lossy: string, titles: string[]): string | null {
  if (!LOST.test(lossy)) return null;
  return titles.find((t) => t !== lossy && preferUnlossy(lossy, t) === t) ?? null;
}

/** Artist part of a song key (the title part has no "|": keyText drops punctuation). */
const artistPart = (key: string) => key.slice(key.indexOf("|") + 1);

export function planRekey(songs: StoredSong[]): RekeyPlan {
  const byKey = new Map<string, StoredSong[]>();
  for (const s of songs) {
    const key = songKey(s.title, s.artistName);
    const list = byKey.get(key);
    if (list) list.push(s);
    else byKey.set(key, [s]);
  }

  // Groups whose titles all lost characters join the single other group of the same artist they match.
  const keysByArtist = new Map<string, string[]>();
  for (const key of byKey.keys()) {
    const list = keysByArtist.get(artistPart(key));
    if (list) list.push(key);
    else keysByArtist.set(artistPart(key), [key]);
  }
  const lossyInto = new Map<string, string>();
  for (const [key, members] of byKey) {
    if (!members.every((m) => LOST.test(m.title))) continue;
    const candidates = keysByArtist
      .get(artistPart(key))!
      .filter((k) => k !== key && members.some((m) => cleanTitle(m.title, byKey.get(k)!.map((o) => o.title))));
    if (candidates.length === 1) lossyInto.set(key, candidates[0]);
  }
  for (const [from, to] of lossyInto) {
    if (lossyInto.has(to)) continue; // never fold into a group that is itself folded
    byKey.get(to)!.push(...byKey.get(from)!);
    byKey.delete(from);
  }
  const lossyTargets = new Set([...lossyInto].filter(([, to]) => !lossyInto.has(to)).map(([, to]) => to));

  const merges: SongMerge[] = [];
  const keyUpdates: RekeyPlan["keyUpdates"] = [];
  const titleUpdates: RekeyPlan["titleUpdates"] = [];
  for (const [key, members] of byKey) {
    const [keep, ...losers] = [...members].sort(better);
    if (losers.length > 0) {
      const fill: Fill = {};
      for (const f of FILLABLE) {
        if (keep[f] !== null) continue;
        const donor = losers.find((l) => l[f] !== null);
        if (donor) Object.assign(fill, { [f]: donor[f] });
      }
      merges.push({
        key,
        keepId: keep.id,
        loserIds: losers.map((l) => l.id),
        fill,
        titles: members.map((m) => m.title),
        reason: lossyTargets.has(key) ? "lossy" : "key",
      });
      const title = cleanTitle(keep.title, losers.map((l) => l.title));
      if (title) titleUpdates.push({ id: keep.id, title });
    }
    if (keep.key !== key) keyUpdates.push({ id: keep.id, key });
  }
  return { merges, keyUpdates, titleUpdates };
}

export interface RekeyReport {
  songs: number;
  merged: number;
  keysChanged: number;
  titlesFixed: number;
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

/** Rows that point at a song; `owner` set = unique per (owner, song) in practice, so duplicates are dropped. */
const CHILDREN: { table: string; owner: string | null }[] = [
  { table: "download_url", owner: "url" },
  { table: "song_list_item", owner: "list_id" },
  { table: "installation_song", owner: "installation_id" },
  // A video may hold the same song twice (played at two moments): keep both rows.
  { table: "gameplay_media_song", owner: null },
  // Each play is its own row (the same song played twice at an event)
  { table: "gameplay_event_play", owner: null },
];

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
      if (!owner) continue;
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

  if (plan.titleUpdates.length > 0) {
    await db.query(
      `UPDATE song s SET title = v.title
         FROM (SELECT unnest($1::text[]) AS id, unnest($2::text[]) AS title) v
        WHERE s.id = v.id`,
      [plan.titleUpdates.map((u) => u.id), plan.titleUpdates.map((u) => u.title)],
    );
  }

  return {
    songs: songs.length,
    merged: pairs.length,
    keysChanged: plan.keyUpdates.length,
    titlesFixed: plan.titleUpdates.length,
    plan,
  };
}
