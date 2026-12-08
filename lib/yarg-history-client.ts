"use client";

// Browser side of the YARG history import: opens scores.db with sql.js (SQLite compiled to
// WASM, loaded only when used) and reads it with lib/yarg-history.ts. The file never leaves
// the browser; only the plays picked are sent.

import { YargHistoryError, readYargHistory, type ReadOptions, type YargPlay } from "@/lib/yarg-history";

/** scores.db holds a few KB per play; anything far larger is not it */
const MAX_FILE_BYTES = 200 * 1024 * 1024;
const SQLITE_MAGIC = "SQLite format 3\0";

export async function readYargHistoryFile(file: File, options: ReadOptions = {}): Promise<YargPlay[]> {
  if (file.size < 512 || file.size > MAX_FILE_BYTES) throw new YargHistoryError("notScoresDb");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 16)) !== SQLITE_MAGIC) throw new YargHistoryError("notScoresDb");

  const { default: initSqlJs } = await import("sql.js/dist/sql-wasm-inline.js");
  const SQL = await initSqlJs();
  let db: InstanceType<typeof SQL.Database> | null = null;
  try {
    db = new SQL.Database(bytes);
    return readYargHistory(db, options);
  } catch (err) {
    if (err instanceof YargHistoryError) throw err;
    // Corrupt file, or SQLite that isn't YARG's
    throw new YargHistoryError("notScoresDb");
  } finally {
    db?.close();
  }
}
