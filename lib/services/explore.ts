import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getRedisClient } from "@/lib/redis";
import { createExploreCache } from "@/lib/explore-cache";
import {
  MIN_DECADE,
  maxDecade,
  pickCovers,
  type ExploreCover,
  type ExploreData,
  type ExploreDecade,
  type ExploreOrigin,
  type ArtistHit,
} from "@/lib/explore";
import { escapeLikePattern } from "@/lib/validation";

const TOP_GENRES = 12;
const TOP_ARTISTS = 16;
const COVERS = 4;

type CoverRow = { name: string; count: string | number; covers: (string | null)[] | null };
type DecadeRow = { decade: string | number; count: string | number; covers: (string | null)[] | null };

// The queries below are fixed SQL; every value is a bound parameter.
async function topGenres(): Promise<ExploreCover[]> {
  const rows = await db.execute<CoverRow>(sql`
    SELECT g.name, t.count, c.covers
    FROM (
      SELECT genre_id, count(*) AS count FROM song
      WHERE genre_id IS NOT NULL GROUP BY genre_id ORDER BY count DESC LIMIT ${TOP_GENRES}
    ) t
    JOIN genre g ON g.id = t.genre_id
    CROSS JOIN LATERAL (
      SELECT array_agg(album_image_url) AS covers FROM (
        SELECT album_image_url FROM song
        WHERE genre_id = t.genre_id AND album_image_url IS NOT NULL
        ORDER BY created_at DESC LIMIT ${COVERS * 3}
      ) x
    ) c
    ORDER BY t.count DESC
  `);
  return Array.from(rows).map(toCover);
}

async function topArtists(): Promise<ExploreCover[]> {
  const rows = await db.execute<CoverRow>(sql`
    SELECT a.name, t.count, c.covers
    FROM (
      SELECT artist_id, count(*) AS count FROM song
      GROUP BY artist_id ORDER BY count DESC LIMIT ${TOP_ARTISTS}
    ) t
    JOIN artist a ON a.id = t.artist_id
    CROSS JOIN LATERAL (
      SELECT array_agg(album_image_url) AS covers FROM (
        SELECT album_image_url FROM song
        WHERE artist_id = t.artist_id AND album_image_url IS NOT NULL
        ORDER BY created_at DESC LIMIT ${COVERS * 3}
      ) x
    ) c
    ORDER BY t.count DESC
  `);
  return Array.from(rows).map(toCover);
}

async function decades(): Promise<ExploreDecade[]> {
  const rows = await db.execute<DecadeRow>(sql`
    WITH d AS (
      SELECT (year / 10) * 10 AS decade, count(*) AS count FROM song
      WHERE year BETWEEN ${MIN_DECADE} AND ${maxDecade() + 9}
      GROUP BY 1
    )
    SELECT d.decade, d.count, c.covers
    FROM d
    CROSS JOIN LATERAL (
      SELECT array_agg(album_image_url) AS covers FROM (
        SELECT album_image_url FROM song
        WHERE year BETWEEN d.decade AND d.decade + 9 AND album_image_url IS NOT NULL
        ORDER BY created_at DESC LIMIT ${COVERS * 3}
      ) x
    ) c
    ORDER BY d.decade DESC
  `);
  return Array.from(rows).map((r) => ({
    decade: Number(r.decade),
    count: Number(r.count),
    covers: pickCovers(r.covers, COVERS),
  }));
}

const TOP_BRAZIL_ARTISTS = 12;

/** The Brazilian card (all songs of artists with origin 'br') and its top artists. */
async function brazil(): Promise<ExploreOrigin | null> {
  const [totals, artists] = await Promise.all([
    db.execute<{ count: string | number; covers: (string | null)[] | null }>(sql`
      WITH br AS (SELECT id FROM artist WHERE origin = 'br')
      SELECT
        (SELECT count(*) FROM song WHERE artist_id IN (SELECT id FROM br)) AS count,
        (SELECT array_agg(album_image_url) FROM (
          SELECT album_image_url FROM song
          WHERE artist_id IN (SELECT id FROM br) AND album_image_url IS NOT NULL
          ORDER BY created_at DESC LIMIT ${COVERS * 3}
        ) x) AS covers
    `),
    db.execute<CoverRow>(sql`
      SELECT a.name, t.count, c.covers
      FROM (
        SELECT s.artist_id, count(*) AS count FROM song s
        JOIN artist ar ON ar.id = s.artist_id AND ar.origin = 'br'
        GROUP BY s.artist_id ORDER BY count DESC LIMIT ${TOP_BRAZIL_ARTISTS}
      ) t
      JOIN artist a ON a.id = t.artist_id
      CROSS JOIN LATERAL (
        SELECT array_agg(album_image_url) AS covers FROM (
          SELECT album_image_url FROM song
          WHERE artist_id = t.artist_id AND album_image_url IS NOT NULL
          ORDER BY created_at DESC LIMIT ${COVERS * 3}
        ) x
      ) c
      ORDER BY t.count DESC, a.name
    `),
  ]);
  const total = Array.from(totals)[0];
  const count = Number(total?.count ?? 0);
  if (count === 0) return null;
  return { count, covers: pickCovers(total.covers, COVERS), artists: Array.from(artists).map(toCover) };
}

function toCover(r: CoverRow): ExploreCover {
  return { name: r.name, count: Number(r.count), covers: pickCovers(r.covers, COVERS) };
}

async function compute(): Promise<ExploreData> {
  const [genres, artists, decadeList, brazilData] = await Promise.all([topGenres(), topArtists(), decades(), brazil()]);
  return { genres, artists, decades: decadeList, brazil: brazilData, generatedAt: new Date().toISOString() };
}

const cache = createExploreCache<ExploreData>({
  store: {
    get: (k) => getRedisClient().get(k),
    set: (k, v) => getRedisClient().set(k, v),
    del: (k) => getRedisClient().del(k),
    incr: (k) => getRedisClient().incr(k),
  },
  compute,
});

type ArtistRow = { name: string; count: string | number; cover: string | null };
const ARTIST_HITS = 6;

/**
 * Artists whose name is similar to `term` (trigram `%`, tolerates typos) or starts with it
 * (short terms rarely pass the similarity threshold); both use the GIN index
 * artist_name_trgm_idx. Exact name first, then prefix matches, then the artists with more
 * songs. `term` must already be normalized (normalizeSearchTerm); it is only a bound parameter.
 */
async function searchArtists(term: string): Promise<ArtistHit[]> {
  const prefix = `${escapeLikePattern(term)}%`;
  const exact = sql`lower(ar.name) = lower(${term})`;
  const starts = sql`ar.name ILIKE ${prefix}`;
  const rows = await db.execute<ArtistRow>(sql`
    SELECT a.name, a.count, cv.cover
    FROM (
      SELECT ar.id, ar.name, count(*) AS count,
             ${exact} AS exact, ${starts} AS starts
      FROM artist ar
      JOIN song s ON s.artist_id = ar.id
      WHERE ar.name % ${term} OR ${starts}
      GROUP BY ar.id, ar.name
      ORDER BY exact DESC, starts DESC, count(*) DESC, similarity(ar.name, ${term}) DESC
      LIMIT ${ARTIST_HITS}
    ) a
    LEFT JOIN LATERAL (
      SELECT album_image_url AS cover FROM song
      WHERE artist_id = a.id AND album_image_url IS NOT NULL
      ORDER BY created_at DESC LIMIT 1
    ) cv ON true
    ORDER BY a.exact DESC, a.starts DESC, a.count DESC
  `);
  return Array.from(rows).map((r) => ({
    name: r.name,
    count: Number(r.count),
    cover: pickCovers([r.cover], 1)[0] ?? null,
  }));
}

export const ExploreService = {
  searchArtists,
  /** Shelves for /explore. Cached in Redis until songs change (see `invalidate`). */
  getShelves: () => cache.get(),
  /** Call after songs are written; `warm` recomputes right away (use it from the worker). */
  invalidate: (opts?: { warm?: boolean }) => cache.invalidate(opts),
};
