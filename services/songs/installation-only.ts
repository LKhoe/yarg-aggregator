import { and, eq, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { alias, type PgDatabase, type PgQueryResultHKT } from "drizzle-orm/pg-core";
import { downloadUrl, installationSong, song } from "@/lib/db/schema";

// Any Drizzle Postgres database or transaction
type Db = Pick<PgDatabase<PgQueryResultHKT>, "select">;

/**
 * Songs of an installation that exist only because of it: no download URL
 * (songs have no source column; a provider fetch adds one), no album image,
 * and no link to any other installation.
 */
export function installationOnlySongs(db: Db, installationId: string) {
  const otherLink = alias(installationSong, "other_link");
  return db
    .select({ id: installationSong.songId })
    .from(installationSong)
    .innerJoin(song, eq(song.id, installationSong.songId))
    .where(
      and(
        eq(installationSong.installationId, installationId),
        or(isNull(song.albumImageUrl), eq(song.albumImageUrl, "")),
        notExists(
          db.select({ one: sql`1` }).from(downloadUrl).where(eq(downloadUrl.songId, song.id)),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(otherLink)
            .where(and(eq(otherLink.songId, song.id), ne(otherLink.installationId, installationId))),
        ),
      ),
    );
}
