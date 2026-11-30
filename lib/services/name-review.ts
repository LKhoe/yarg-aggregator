import { and, count, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { album, artist, genre, nameAlias, nameReviewIgnore, song } from "@/lib/db/schema";
import { ExploreService } from "@/lib/services/explore";
import { nameKey } from "@/services/names/name-key";
import { buildSuggestions, type ReviewSuggestion } from "@/services/names/review";

export const NAME_KINDS = ["artist", "album", "genre"] as const;
export type NameKind = (typeof NAME_KINDS)[number];

const TABLES = {
  artist: { table: artist, column: song.artistId, field: "artistId" },
  album: { table: album, column: song.albumId, field: "albumId" },
  genre: { table: genre, column: song.genreId, field: "genreId" },
} as const;

export class MergeError extends Error {}

export const NameReviewService = {
  /** Level-5 and ambiguous-lossy suggestions that no admin dismissed yet. */
  async suggestions(kind: NameKind): Promise<ReviewSuggestion[]> {
    const { table, column } = TABLES[kind];
    const [rows, ignored] = await Promise.all([
      db
        .select({ id: table.id, name: table.name, nameKey: table.nameKey, songs: count(song.id) })
        .from(table)
        .leftJoin(song, eq(column, table.id))
        .groupBy(table.id),
      db.select({ signature: nameReviewIgnore.signature }).from(nameReviewIgnore).where(eq(nameReviewIgnore.kind, kind)),
    ]);
    return buildSuggestions(
      rows.map((r) => ({ ...r, songs: Number(r.songs) })),
      new Set(ignored.map((i) => i.signature)),
    );
  },

  /**
   * Folds `memberIds` into `targetId`: songs move, each member's key becomes an alias of the target's
   * (so later fetches and the boot-time merge keep them together), then the members are deleted.
   */
  async merge(kind: NameKind, targetId: string, memberIds: string[], userId: string) {
    const { table, column, field } = TABLES[kind];
    const ids = [...new Set(memberIds)].filter((id) => id !== targetId);
    if (ids.length === 0) throw new MergeError("Nothing to merge");

    const moved = await db.transaction(async (tx) => {
      const rows = await tx.select().from(table).where(inArray(table.id, [targetId, ...ids]));
      const target = rows.find((r) => r.id === targetId);
      const members = rows.filter((r) => r.id !== targetId);
      if (!target || members.length !== ids.length) throw new MergeError("Unknown id");
      const targetKey = target.nameKey ?? nameKey(target.name);
      const memberKeys = members.map((m) => m.nameKey ?? nameKey(m.name));

      // Earlier aliases that pointed at a member now point at the target.
      await tx
        .update(nameAlias)
        .set({ targetKey, targetName: target.name })
        .where(and(eq(nameAlias.kind, kind), inArray(nameAlias.targetKey, memberKeys)));
      await tx
        .insert(nameAlias)
        .values(memberKeys.map((aliasKey) => ({ kind, aliasKey, targetKey, targetName: target.name, createdBy: userId })))
        .onConflictDoUpdate({
          target: [nameAlias.kind, nameAlias.aliasKey],
          set: { targetKey, targetName: target.name, createdBy: userId },
        });

      const updated = await tx
        .update(song)
        .set({ [field]: targetId })
        .where(inArray(column, ids))
        .returning({ id: song.id });
      await tx.delete(table).where(inArray(table.id, ids));
      return updated.length;
    });

    // Never throws; not awaited so the admin request doesn't wait for the shelves to be recomputed.
    void ExploreService.invalidate({ warm: true });
    return { merged: ids.length, songsMoved: moved };
  },

  async ignore(kind: NameKind, signature: string, userId: string) {
    await db
      .insert(nameReviewIgnore)
      .values({ kind, signature, createdBy: userId })
      .onConflictDoNothing();
  },
};
