// =============================================================================
// YARG play history: reads YARG's score database (`scores/scores.db`, SQLite) in
// the browser and turns it into the plays saved on a gameplay event.
//
// Layout (YARG `Assets/Script/Scores`, written by sqlite-net with its defaults):
//   GameRecords  one row per finished song: Date (.NET ticks of the PC's local
//                time, `DateTime.Now`), SongName/SongArtist/SongCharter,
//                SongChecksum, BandScore, BandStars, SongSpeed, PlayedWithReplay, HasBots
//   PlayerScores one row per player of a record (GameRecordId): Instrument,
//                Difficulty, Score, Stars, NotesHit/NotesMissed, IsFc, IsReplay, Percent
//   Players      Id (Guid) -> Name
// Columns were added over YARG versions, so each optional one is read only if it exists.
// Client-safe: no Node or DB imports. The SQLite engine (sql.js) is passed in.
// =============================================================================

/** The part of a sql.js `Database` used here */
export interface SqlDatabase {
  exec(sql: string): { columns: string[]; values: unknown[][] }[];
}

/** YARG.Core `Instrument` (byte enum) */
export const YARG_INSTRUMENTS: Record<number, string> = {
  0: "FiveFretGuitar",
  1: "FiveFretBass",
  2: "FiveFretRhythm",
  3: "FiveFretCoopGuitar",
  4: "Keys",
  10: "SixFretGuitar",
  11: "SixFretBass",
  12: "SixFretRhythm",
  13: "SixFretCoopGuitar",
  14: "SixLaneKeys",
  20: "FourLaneDrums",
  21: "ProDrums",
  22: "FiveLaneDrums",
  23: "EliteDrums",
  30: "ProGuitar_17Fret",
  31: "ProGuitar_22Fret",
  32: "ProBass_17Fret",
  33: "ProBass_22Fret",
  34: "ProKeys",
  40: "Vocals",
  41: "Harmony",
  42: "PartyVocals",
  255: "Band",
};

/** YARG.Core `Difficulty` */
export const YARG_DIFFICULTIES = ["Beginner", "Easy", "Medium", "Hard", "Expert", "ExpertPlus"] as const;

export const MAX_PLAYERS_PER_PLAY = 16;

export interface YargPlayer {
  name: string | null;
  /** YARG.Core `Instrument` name, e.g. "ProDrums" */
  instrument: string;
  /** YARG.Core `Difficulty` name, e.g. "Expert" */
  difficulty: string;
  score: number;
  /** 0–5; 6 = gold stars */
  stars: number;
  /** 0–100, null when unknown */
  percent: number | null;
  isFc: boolean;
}

export interface YargPlay {
  /** Stable across re-imports of the same file: when + which chart */
  sourceKey: string;
  playedAt: string; // ISO
  title: string;
  artist: string;
  charter: string | null;
  bandScore: number;
  bandStars: number;
  /** 1 = 100% */
  songSpeed: number;
  hasBots: boolean;
  players: YargPlayer[];
}

export class YargHistoryError extends Error {
  constructor(public readonly code: "notScoresDb") {
    super(code);
  }
}

// .NET ticks (100 ns) between 0001-01-01 and 1970-01-01
const TICKS_AT_UNIX_EPOCH = 621_355_968_000_000_000;

/**
 * A record's `Date`. sqlite-net stores `DateTime.Now` as ticks of the local wall clock (no time
 * zone), so the time is read as local time of this browser, assumed to be where YARG ran.
 * Older/other settings may store text (`2026-12-07T19:30:00.0000000`), also local.
 */
export function yargDateToDate(value: unknown): Date | null {
  if (typeof value === "number" || typeof value === "bigint") {
    const ticks = Number(value);
    if (!Number.isFinite(ticks) || ticks <= TICKS_AT_UNIX_EPOCH) return null;
    // Wall clock as if it were UTC, then rebuilt as local time
    const wall = new Date((ticks - TICKS_AT_UNIX_EPOCH) / 10_000);
    const d = new Date(
      wall.getUTCFullYear(),
      wall.getUTCMonth(),
      wall.getUTCDate(),
      wall.getUTCHours(),
      wall.getUTCMinutes(),
      wall.getUTCSeconds(),
      wall.getUTCMilliseconds(),
    );
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === "string") {
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?/.exec(value.trim());
    if (!m) return null;
    const [, y, mo, da, h, mi, s, ms] = m;
    const d = new Date(+y, +mo - 1, +da, +h, +mi, s ? +s : 0, ms ? +ms.padEnd(3, "0") : 0);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function toHex(value: unknown): string | null {
  if (!(value instanceof Uint8Array) || value.length === 0) return null;
  return Array.from(value, (b) => b.toString(16).padStart(2, "0")).join("");
}

function columnsOf(db: SqlDatabase, table: string): Set<string> {
  const [res] = db.exec(`PRAGMA table_info("${table}")`);
  if (!res) return new Set();
  const nameIdx = res.columns.indexOf("name");
  return new Set(res.values.map((row) => String(row[nameIdx])));
}

function rows(db: SqlDatabase, sql: string): Record<string, unknown>[] {
  const [res] = db.exec(sql);
  if (!res) return [];
  return res.values.map((row) => Object.fromEntries(res.columns.map((c, i) => [c, row[i]])));
}

const num = (v: unknown, fallback = 0) => {
  const n = typeof v === "bigint" ? Number(v) : typeof v === "number" ? v : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
};
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** `"col"` if the table has it, else `NULL AS "col"` */
function pick(cols: Set<string>, alias: string, col: string) {
  return cols.has(col) ? `${alias}."${col}" AS "${col}"` : `NULL AS "${col}"`;
}

export interface ReadOptions {
  from?: Date;
  to?: Date;
}

/**
 * Every song played (replays left out), newest first; only those in [from, to] when given.
 * Throws `YargHistoryError("notScoresDb")` when the file isn't YARG's score database.
 */
export function readYargHistory(db: SqlDatabase, options: ReadOptions = {}): YargPlay[] {
  const gr = columnsOf(db, "GameRecords");
  for (const required of ["Id", "Date", "SongName", "SongArtist"]) {
    if (!gr.has(required)) throw new YargHistoryError("notScoresDb");
  }

  const records = rows(
    db,
    `SELECT gr."Id" AS "Id", gr."Date" AS "Date", gr."SongName" AS "SongName", gr."SongArtist" AS "SongArtist",
            ${["SongCharter", "SongChecksum", "BandScore", "BandStars", "SongSpeed", "PlayedWithReplay", "HasBots"]
              .map((c) => pick(gr, "gr", c))
              .join(", ")}
       FROM "GameRecords" gr`,
  );

  const playersByRecord = new Map<number, YargPlayer[]>();
  const ps = columnsOf(db, "PlayerScores");
  if (ps.has("GameRecordId") && ps.has("Instrument")) {
    const hasPlayers = ps.has("PlayerId") && columnsOf(db, "Players").has("Name");
    const playerRows = rows(
      db,
      `SELECT ps."GameRecordId" AS "GameRecordId", ps."Instrument" AS "Instrument",
              ${["Difficulty", "Score", "Stars", "NotesHit", "NotesMissed", "IsFc", "IsReplay", "Percent"]
                .map((c) => pick(ps, "ps", c))
                .join(", ")},
              ${hasPlayers ? `p."Name"` : "NULL"} AS "Name"
         FROM "PlayerScores" ps
         ${hasPlayers ? `LEFT JOIN "Players" p ON p."Id" = ps."PlayerId"` : ""}
        ORDER BY ps."Id"`,
    );
    for (const r of playerRows) {
      if (num(r.IsReplay) === 1) continue;
      const id = num(r.GameRecordId, -1);
      const hit = num(r.NotesHit);
      const missed = num(r.NotesMissed);
      const rawPercent = r.Percent === null || r.Percent === undefined ? null : num(r.Percent, Number.NaN);
      const fraction =
        rawPercent !== null && Number.isFinite(rawPercent) ? rawPercent : hit + missed > 0 ? hit / (hit + missed) : null;
      const list = playersByRecord.get(id) ?? [];
      if (list.length >= MAX_PLAYERS_PER_PLAY) continue;
      list.push({
        name: text(r.Name),
        instrument: YARG_INSTRUMENTS[num(r.Instrument, -1)] ?? "Unknown",
        difficulty: YARG_DIFFICULTIES[num(r.Difficulty, -1)] ?? "Unknown",
        score: Math.max(0, Math.round(num(r.Score))),
        stars: Math.min(6, Math.max(0, num(r.Stars))),
        percent: fraction === null ? null : Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10,
        isFc: num(r.IsFc) === 1,
      });
      playersByRecord.set(id, list);
    }
  }

  const from = options.from?.getTime() ?? -Infinity;
  const to = options.to?.getTime() ?? Infinity;
  const plays: YargPlay[] = [];
  for (const r of records) {
    if (num(r.PlayedWithReplay) === 1) continue; // watching a replay, not playing
    const date = yargDateToDate(r.Date);
    const title = text(r.SongName);
    if (!date || !title) continue;
    if (date.getTime() < from || date.getTime() > to) continue;
    const playedAt = date.toISOString();
    const speed = num(r.SongSpeed, 1);
    plays.push({
      sourceKey: `${playedAt}|${toHex(r.SongChecksum) ?? title.toLowerCase()}`,
      playedAt,
      title,
      artist: text(r.SongArtist) ?? "",
      charter: text(r.SongCharter),
      bandScore: Math.max(0, Math.round(num(r.BandScore))),
      bandStars: Math.min(6, Math.max(0, num(r.BandStars))),
      songSpeed: speed > 0 ? Math.round(speed * 100) / 100 : 1,
      hasBots: num(r.HasBots) === 1,
      players: playersByRecord.get(num(r.Id, -1)) ?? [],
    });
  }
  return plays.sort((a, b) => b.playedAt.localeCompare(a.playedAt));
}

/**
 * The window of an event used to pick its plays: from the start to the end, or to the end of the
 * start's day when it has no end; with an hour of slack each side (clocks, late entries).
 */
export function eventPlayWindow(startsAt: string, endsAt: string | null): { from: Date; to: Date } {
  const SLACK = 60 * 60 * 1000;
  const start = new Date(startsAt);
  let end: Date;
  if (endsAt) end = new Date(endsAt);
  else {
    end = new Date(start);
    end.setHours(23, 59, 59, 999);
  }
  return { from: new Date(start.getTime() - SLACK), to: new Date(end.getTime() + SLACK) };
}

/** Icon key of `InstrumentIcon` for a YARG instrument name */
export function instrumentIconKey(instrument: string): string {
  if (/Drums$/.test(instrument)) return "drums";
  if (/Bass/.test(instrument)) return "bass";
  if (/Keys$/.test(instrument)) return "keys";
  if (instrument === "Harmony") return "harmony_3";
  if (/Vocals$/.test(instrument)) return "vocals";
  if (/Guitar|Rhythm/.test(instrument)) return "guitar";
  return instrument;
}
