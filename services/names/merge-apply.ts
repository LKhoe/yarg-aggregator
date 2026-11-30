// Applies `planMerge` to the artist, album and genre tables. Runs inside the caller's transaction
// (the boot script, or the admin review) through a minimal `query` interface (pg.Client / PoolClient).

import { planMerge, type MergePlan, type NameRow } from "./merge-plan";

export interface Queryable {
  query<R = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}

export const NAME_TABLES = [
  { table: "artist", column: "artist_id" },
  { table: "album", column: "album_id" },
  { table: "genre", column: "genre_id" },
] as const;

export type NameTable = (typeof NAME_TABLES)[number]["table"];

export interface TableReport {
  table: NameTable;
  rows: number;
  groups: number;
  rowsMerged: number;
  songsMoved: number;
  renamed: number;
  keysSet: number;
  orphansDeleted: number;
  plan: MergePlan;
}

const columnOf = (table: NameTable) => NAME_TABLES.find((t) => t.table === table)!.column;

export async function loadNameRows(db: Queryable, table: NameTable): Promise<NameRow[]> {
  // Table and column names come from NAME_TABLES, never from input.
  const { rows } = await db.query<{ id: string; name: string; name_key: string | null; songs: string }>(
    `SELECT t.id, t.name, t.name_key, count(s.id) AS songs
       FROM ${table} t LEFT JOIN song s ON s.${columnOf(table)} = t.id
      GROUP BY t.id`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, nameKey: r.name_key, songs: Number(r.songs) }));
}

export async function loadAliases(db: Queryable, table: NameTable): Promise<Map<string, string>> {
  const { rows } = await db.query<{ alias_key: string; target_key: string }>(
    "SELECT alias_key, target_key FROM name_alias WHERE kind = $1",
    [table],
  );
  return new Map(rows.map((r) => [r.alias_key, r.target_key]));
}

/** Moves the songs of each merged row to the kept row and deletes the merged rows. */
export async function mergeRows(
  db: Queryable,
  table: NameTable,
  pairs: { from: string; to: string }[],
): Promise<number> {
  if (pairs.length === 0) return 0;
  const column = columnOf(table);
  const moved = await db.query(
    `UPDATE song s SET ${column} = m.keep
       FROM (SELECT unnest($1::text[]) AS loser, unnest($2::text[]) AS keep) m
      WHERE s.${column} = m.loser`,
    [pairs.map((p) => p.from), pairs.map((p) => p.to)],
  );
  await db.query(`DELETE FROM ${table} WHERE id = ANY($1::text[])`, [pairs.map((p) => p.from)]);
  return moved.rowCount ?? 0;
}

/** Sets name / name_key on kept rows. Two steps so a swap of names never trips the unique indexes. */
export async function renameRows(db: Queryable, table: NameTable, updates: MergePlan["updates"]): Promise<void> {
  if (updates.length === 0) return;
  const ids = updates.map((u) => u.id);
  await db.query(
    `UPDATE ${table} SET name = '\u0001' || id, name_key = NULL WHERE id = ANY($1::text[])`,
    [ids],
  );
  await db.query(
    `UPDATE ${table} t SET name = v.name, name_key = v.key
       FROM (SELECT unnest($1::text[]) AS id, unnest($2::text[]) AS name, unnest($3::text[]) AS key) v
      WHERE t.id = v.id`,
    [ids, updates.map((u) => u.name), updates.map((u) => u.nameKey)],
  );
}

export async function saveAliases(
  db: Queryable,
  table: NameTable,
  aliases: { aliasKey: string; targetKey: string; targetName: string }[],
  createdBy: string | null = null,
): Promise<void> {
  for (const a of aliases) {
    await db.query(
      `INSERT INTO name_alias (id, kind, alias_key, target_key, target_name, created_by)
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5)
       ON CONFLICT (kind, alias_key) DO UPDATE
         SET target_key = excluded.target_key, target_name = excluded.target_name`,
      [table, a.aliasKey, a.targetKey, a.targetName, createdBy],
    );
  }
}

export async function deleteOrphans(db: Queryable, table: NameTable): Promise<number> {
  const res = await db.query(
    `DELETE FROM ${table} t WHERE NOT EXISTS (SELECT 1 FROM song s WHERE s.${columnOf(table)} = t.id)`,
  );
  return res.rowCount ?? 0;
}

/** Plans and applies the automatic merge of one table. */
export async function dedupeTable(db: Queryable, table: NameTable): Promise<TableReport> {
  const rows = await loadNameRows(db, table);
  const plan = planMerge(rows, await loadAliases(db, table));
  const pairs = plan.groups.flatMap((g) => g.mergeIds.map((from) => ({ from, to: g.keepId })));
  const songsMoved = await mergeRows(db, table, pairs);
  await renameRows(db, table, plan.updates);
  await saveAliases(
    db,
    table,
    plan.aliases.map((a) => ({
      ...a,
      targetName: plan.groups.find((g) => g.key === a.targetKey)?.displayName ?? a.targetKey,
    })),
  );
  const orphansDeleted = await deleteOrphans(db, table);
  return {
    table,
    rows: rows.length,
    groups: plan.groups.length,
    rowsMerged: pairs.length,
    songsMoved,
    renamed: plan.updates.filter((u) => u.renamed).length,
    keysSet: plan.updates.length,
    orphansDeleted,
    plan,
  };
}

export function changed(report: TableReport): boolean {
  return report.rowsMerged > 0 || report.keysSet > 0 || report.orphansDeleted > 0;
}
