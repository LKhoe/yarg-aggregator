import { and, count, desc, eq, gte, ilike, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { artist, artistOriginDecision, song } from "@/lib/db/schema";
import { ExploreService } from "@/lib/services/explore";
import { escapeLikePattern } from "@/lib/validation";
import type { Queryable } from "@/services/names/merge-apply";
import { nameKey } from "@/services/names/name-key";
import { loadArtistSongs, refreshOrigins } from "@/services/origin/apply";
import { detectOrigin, type Origin, type OriginReport } from "@/services/origin/detect";

export const ORIGIN_FILTERS = ["pending", "guess", "br", "search"] as const;
export type OriginFilter = (typeof ORIGIN_FILTERS)[number];

export interface OriginArtist {
  id: string;
  name: string;
  songs: number;
  origin: string | null;
  source: string | null;
  report: OriginReport;
}

const PAGE = 50;

/** The shared `query` interface (services/names/merge-apply) over the app's postgres-js pool. */
const queryable: Queryable = {
  async query(text, params) {
    const rows = await db.$client.unsafe(text, (params ?? []) as never[]);
    return { rows: [...rows] as never[], rowCount: rows.count };
  },
};

export class OriginError extends Error {}

export const OriginService = {
  /** Re-detects the artists whose songs a fetch run wrote (song.updated_at >= since). */
  async refreshSince(since: Date) {
    const rows = await db.selectDistinct({ id: song.artistId }).from(song).where(gte(song.updatedAt, since));
    return refreshOrigins(queryable, rows.map((r) => r.id));
  },

  /** Artists for the admin review: the queue, the initial guesses, all Brazilians, or a name search. */
  async list(filter: OriginFilter, term?: string): Promise<OriginArtist[]> {
    const where =
      filter === "pending"
        ? eq(artist.origin, "pending")
        : filter === "guess"
          ? eq(artist.originSource, "guess")
          : filter === "br"
            ? eq(artist.origin, "br")
            : term
              ? ilike(artist.name, `%${escapeLikePattern(term)}%`)
              : null;
    if (!where) return [];

    const rows = await db
      .select({
        id: artist.id,
        name: artist.name,
        origin: artist.origin,
        source: artist.originSource,
        songs: count(song.id),
      })
      .from(artist)
      .innerJoin(song, eq(song.artistId, artist.id))
      .where(and(where, filter === "search" ? undefined : isNotNull(artist.origin)))
      .groupBy(artist.id)
      .orderBy(desc(count(song.id)), artist.name)
      .limit(PAGE);

    const songs = await loadArtistSongs(queryable, rows.map((r) => r.id));
    return rows.map((r) => ({
      ...r,
      songs: Number(r.songs),
      report: detectOrigin(r.name, songs.get(r.id) ?? []),
    }));
  },

  /** Saves an admin decision by name_key (`null` = back to the detector) and applies it. */
  async decide(artistId: string, origin: Origin | null, userId: string) {
    const [row] = await db.select({ name: artist.name, nameKey: artist.nameKey }).from(artist).where(eq(artist.id, artistId));
    if (!row) throw new OriginError("Unknown artist");
    const key = row.nameKey ?? nameKey(row.name);
    if (origin) {
      await db
        .insert(artistOriginDecision)
        .values({ nameKey: key, origin, source: "admin", decidedBy: userId })
        .onConflictDoUpdate({
          target: artistOriginDecision.nameKey,
          set: { origin, source: "admin", decidedBy: userId, updatedAt: new Date() },
        });
    } else {
      await db.delete(artistOriginDecision).where(eq(artistOriginDecision.nameKey, key));
    }
    await refreshOrigins(queryable, [artistId]);
    const [after] = await db
      .select({ origin: artist.origin, source: artist.originSource })
      .from(artist)
      .where(inArray(artist.id, [artistId]));
    void ExploreService.invalidate({ warm: true });
    return after;
  },
};
