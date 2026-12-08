import { beforeAll, describe, expect, it } from "vitest";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import {
  YargHistoryError,
  eventPlayWindow,
  instrumentIconKey,
  readYargHistory,
  yargDateToDate,
} from "./yarg-history";

let SQL: SqlJsStatic;
beforeAll(async () => {
  SQL = await initSqlJs();
});

const EPOCH_TICKS = BigInt("621355968000000000");
/** .NET ticks of a local wall-clock time, as sqlite-net stores `DateTime.Now` */
function ticks(y: number, mo: number, d: number, h: number, mi: number): string {
  return (BigInt(Date.UTC(y, mo - 1, d, h, mi)) * BigInt(10_000) + EPOCH_TICKS).toString();
}

// DDL as sqlite-net's CreateTable<T>() writes it for YARG's records (current version)
const CURRENT_SCHEMA = `
create table "GameRecords"("Id" integer primary key autoincrement not null, "Date" bigint, "SongChecksum" blob,
  "GameVersion" varchar, "SongName" varchar, "SongArtist" varchar, "SongCharter" varchar, "ReplayFileName" varchar,
  "ReplayChecksum" blob, "BandScore" integer, "BandStars" integer, "SongSpeed" float, "PlayedWithReplay" integer,
  "HasBots" integer);
create table "PlayerScores"("Id" integer primary key autoincrement not null, "GameRecordId" integer,
  "PlayerId" varchar(36), "Instrument" integer, "Difficulty" integer, "VocalChartSource" integer,
  "VocalChartSelection" integer, "EnginePresetId" varchar(36), "Score" integer, "Stars" integer, "NotesHit" integer,
  "NotesMissed" integer, "IsFc" integer, "IsReplay" integer, "Percent" float);
create table "Players"("Id" varchar(36) primary key not null, "Name" varchar);
`;

function currentDb() {
  const db = new SQL.Database();
  db.exec(CURRENT_SCHEMA);
  db.exec(`
    insert into "Players" values ('p-1', 'Leo'), ('p-2', 'Ana');
    insert into "GameRecords" ("Id","Date","SongChecksum","SongName","SongArtist","SongCharter","BandScore","BandStars","SongSpeed","PlayedWithReplay","HasBots")
      values (1, ${ticks(2026, 12, 5, 20, 15)}, x'0a0b', 'Everlong', 'Foo Fighters', 'Harmonix', 250000, 5, 1.0, 0, 0),
             (2, ${ticks(2026, 12, 5, 20, 22)}, x'0c0d', 'Toxicity', 'System of a Down', null, 180000, 6, 1.25, 0, 1),
             (3, ${ticks(2026, 12, 5, 20, 30)}, x'0a0b', 'Everlong', 'Foo Fighters', 'Harmonix', 250000, 5, 1.0, 1, 0),
             (4, ${ticks(2026, 11, 1, 18, 0)}, x'0e0f', 'Old Song', 'Someone', null, 1000, 1, 1.0, 0, 0);
    insert into "PlayerScores" ("GameRecordId","PlayerId","Instrument","Difficulty","Score","Stars","NotesHit","NotesMissed","IsFc","IsReplay","Percent")
      values (1, 'p-1', 21, 4, 120000, 5, 900, 0, 1, 0, 1.0),
             (1, 'p-2', 40, 3, 80000, 4, 300, 100, 0, 0, null),
             (2, 'p-1', 0, 5, 180000, 6, 1000, 3, 0, 0, 0.997),
             (3, 'p-1', 21, 4, 120000, 5, 900, 0, 1, 1, 1.0);
  `);
  return db;
}

describe("yargDateToDate", () => {
  it("reads sqlite-net ticks as local wall-clock time", () => {
    const d = yargDateToDate(Number(ticks(2026, 12, 5, 20, 15)));
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(11);
    expect(d?.getDate()).toBe(5);
    expect(d?.getHours()).toBe(20);
    expect(d?.getMinutes()).toBe(15);
  });

  it("reads text dates as local time", () => {
    const d = yargDateToDate("2026-12-05T20:15:30.1234567");
    expect([d?.getHours(), d?.getMinutes(), d?.getSeconds(), d?.getMilliseconds()]).toEqual([20, 15, 30, 123]);
  });

  it("rejects anything else", () => {
    expect(yargDateToDate(null)).toBeNull();
    expect(yargDateToDate(0)).toBeNull();
    expect(yargDateToDate("yesterday")).toBeNull();
  });
});

describe("readYargHistory", () => {
  it("lists plays newest first with their players, leaving replays out", () => {
    const plays = readYargHistory(currentDb());
    expect(plays.map((p) => p.title)).toEqual(["Toxicity", "Everlong", "Old Song"]);

    const everlong = plays[1];
    expect(everlong).toMatchObject({
      artist: "Foo Fighters",
      charter: "Harmonix",
      bandScore: 250000,
      bandStars: 5,
      songSpeed: 1,
      hasBots: false,
    });
    expect(everlong.sourceKey).toBe(`${everlong.playedAt}|0a0b`);
    expect(everlong.players).toEqual([
      { name: "Leo", instrument: "ProDrums", difficulty: "Expert", score: 120000, stars: 5, percent: 100, isFc: true },
      // No stored percent: computed from notes hit/missed
      { name: "Ana", instrument: "Vocals", difficulty: "Hard", score: 80000, stars: 4, percent: 75, isFc: false },
    ]);

    expect(plays[0]).toMatchObject({ songSpeed: 1.25, hasBots: true, bandStars: 6, charter: null });
    expect(plays[0].players[0]).toMatchObject({ instrument: "FiveFretGuitar", difficulty: "ExpertPlus", percent: 99.7 });
  });

  it("keeps only plays inside the window", () => {
    const plays = readYargHistory(currentDb(), {
      from: new Date(2026, 11, 5, 20, 20),
      to: new Date(2026, 11, 5, 23, 0),
    });
    expect(plays.map((p) => p.title)).toEqual(["Toxicity"]);
  });

  it("reads older databases without the later columns or the Players table", () => {
    const db = new SQL.Database();
    db.exec(`
      create table "GameRecords"("Id" integer primary key autoincrement not null, "Date" bigint, "SongChecksum" blob,
        "SongName" varchar, "SongArtist" varchar, "BandScore" integer, "BandStars" integer);
      create table "PlayerScores"("Id" integer primary key autoincrement not null, "GameRecordId" integer,
        "PlayerId" varchar(36), "Instrument" integer, "Difficulty" integer, "Score" integer, "Stars" integer,
        "NotesHit" integer, "NotesMissed" integer, "IsFc" integer);
      insert into "GameRecords" values (1, ${ticks(2025, 3, 1, 10, 0)}, null, 'Song', 'Band', 5000, 3);
      insert into "PlayerScores" ("GameRecordId","Instrument","Difficulty","Score","Stars","NotesHit","NotesMissed","IsFc")
        values (1, 1, 2, 5000, 3, 10, 10, 0);
    `);
    const [play] = readYargHistory(db);
    expect(play).toMatchObject({ title: "Song", charter: null, songSpeed: 1, hasBots: false });
    expect(play.sourceKey).toBe(`${play.playedAt}|song`);
    expect(play.players).toEqual([
      { name: null, instrument: "FiveFretBass", difficulty: "Medium", score: 5000, stars: 3, percent: 50, isFc: false },
    ]);
  });

  it("refuses a file that isn't YARG's score database", () => {
    const db = new SQL.Database();
    db.exec(`create table "Songs"("Id" integer)`);
    expect(() => readYargHistory(db)).toThrow(YargHistoryError);
  });
});

describe("eventPlayWindow", () => {
  it("uses start and end with an hour of slack", () => {
    const w = eventPlayWindow(new Date(2026, 11, 5, 19).toISOString(), new Date(2026, 11, 5, 23).toISOString());
    expect(w.from).toEqual(new Date(2026, 11, 5, 18));
    expect(w.to).toEqual(new Date(2026, 11, 6, 0));
  });

  it("runs to the end of the day without an end", () => {
    const w = eventPlayWindow(new Date(2026, 11, 5, 19).toISOString(), null);
    expect(w.to).toEqual(new Date(2026, 11, 6, 0, 59, 59, 999));
  });
});

describe("instrumentIconKey", () => {
  it("maps YARG instruments to the site's icons", () => {
    expect(instrumentIconKey("ProDrums")).toBe("drums");
    expect(instrumentIconKey("ProBass_22Fret")).toBe("bass");
    expect(instrumentIconKey("FiveFretRhythm")).toBe("guitar");
    expect(instrumentIconKey("Harmony")).toBe("harmony_3");
    expect(instrumentIconKey("PartyVocals")).toBe("vocals");
    expect(instrumentIconKey("SixLaneKeys")).toBe("keys");
  });
});
