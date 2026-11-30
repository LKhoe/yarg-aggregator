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
} from "@/lib/explore";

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

function toCover(r: CoverRow): ExploreCover {
  return { name: r.name, count: Number(r.count), covers: pickCovers(r.covers, COVERS) };
}

async function compute(): Promise<ExploreData> {
  const [genres, artists, decadeList] = await Promise.all([topGenres(), topArtists(), decades()]);
  return { genres, artists, decades: decadeList, generatedAt: new Date().toISOString() };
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

export const ExploreService = {
  /** Shelves for /explore. Cached in Redis until songs change (see `invalidate`). */
  getShelves: () => cache.get(),
  /** Call after songs are written; `warm` recomputes right away (use it from the worker). */
  invalidate: (opts?: { warm?: boolean }) => cache.invalidate(opts),
};
