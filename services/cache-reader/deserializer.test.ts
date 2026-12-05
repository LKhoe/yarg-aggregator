import { describe, expect, it } from "vitest";
import { CacheReadError, readYargCache } from "./deserializer";
import {
  CACHE_VERSION_26_10_28,
  CACHE_VERSION_V0_15,
} from "./Song/Cache/CacheReadStrings";
import { ChartFormat } from "./Song/Entries/IniSubEntry";

// Minimal writer for the binary layout YARG.Core's CacheHandler.Serialize produces
class Writer {
  private bytes: number[] = [];

  u8(v: number) {
    this.bytes.push(v & 0xff);
    return this;
  }
  bool(v: boolean) {
    return this.u8(v ? 1 : 0);
  }
  i32(v: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v, true);
    this.bytes.push(...b);
    return this;
  }
  i64(v: bigint) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigInt64(0, v, true);
    this.bytes.push(...b);
    return this;
  }
  str(s: string) {
    const enc = new TextEncoder().encode(s);
    let n = enc.length;
    do {
      let byte = n & 0x7f;
      n >>= 7;
      if (n > 0) byte |= 0x80;
      this.u8(byte);
    } while (n > 0);
    this.bytes.push(...enc);
    return this;
  }
  raw(b: ArrayLike<number>) {
    this.bytes.push(...Array.from(b));
    return this;
  }
  // A length-prefixed node, as read by CacheLoopable
  node(w: Writer) {
    return this.i32(w.length).raw(w.toArray());
  }
  get length() {
    return this.bytes.length;
  }
  toArray() {
    return this.bytes;
  }
}

const dateBinary = (iso: string) =>
  BigInt(Date.parse(iso)) * BigInt(10000) + BigInt("621355968000000000");

interface SongSpec {
  dir: string;
  format: ChartFormat;
  chartFileName: string;
  title: string;
  artist: string;
  // part index (AvailableParts field order) -> intensity (charted on every
  // difficulty); the rest stay absent
  parts?: Record<number, number>;
  // part index -> intensity written without charting the part (song.ini diff_* copied
  // to a variant that has no notes, as YARG does)
  ratedOnly?: Record<number, number>;
  // writes a node too short to parse instead of the entry
  broken?: boolean;
}

const PART = {
  FiveFretGuitar: 1,
  FiveFretBass: 2,
  Keys: 5,
  SixFretGuitar: 6,
  FourLaneDrums: 10,
  ProDrums: 11,
  FiveLaneDrums: 12,
  EliteDrums: 13,
  LeadVocals: 19,
  HarmonyVocals: 20,
};

function writeSong(version: number, song: SongSpec, index: number): Writer {
  const v2610 = version >= CACHE_VERSION_26_10_28;
  const w = new Writer();
  w.str(song.dir).u8(song.format);
  if (v2610) w.str(song.chartFileName);
  w.i64(dateBinary("2026-06-01T00:00:00Z")).bool(false); // chart last write, no ini
  if (v2610 && song.format === ChartFormat.UltraStar) {
    w.str("duet.txt").i64(dateBinary("2026-06-02T00:00:00Z")); // duet chart
    w.i64(dateBinary("2026-06-03T00:00:00Z")); // directory last write
  }

  // SongEntry
  w.raw(new Uint8Array(20).fill(index + 1)); // hash
  // available parts, all absent: no subtracks, intensity -1
  const parts = new Uint8Array(42);
  for (let p = 0; p < 21; p++) parts[p * 2 + 1] = 0xff;
  for (const [part, intensity] of Object.entries(song.ratedOnly ?? {})) {
    parts[Number(part) * 2 + 1] = intensity & 0xff;
  }
  for (const [part, intensity] of Object.entries(song.parts ?? {})) {
    parts[Number(part) * 2] = 0b11111; // easy..expert
    parts[Number(part) * 2 + 1] = intensity & 0xff;
  }
  w.raw(parts);
  for (let c = 0; c < 9; c++) w.i32(index); // string category indices
  if (v2610) w.str(`guid-${index}`);
  w.bool(false).bool(false).i32(1).i32(2); // master, loop, album/playlist track
  w.i64(BigInt(180000)).i64(BigInt(0)).i32(0); // length, offset, rating
  if (v2610) w.bool(true); // clean vocals
  w.i64(BigInt(1)).i64(BigInt(2)).i64(BigInt(3)).i64(BigInt(4)); // preview/video
  if (v2610) w.str("venue").str("character").i32(0); // vocal gender Female
  w.str("covered").str("loading").str("1999");
  if (v2610) w.bool(true).i64(dateBinary("2001-02-03T00:00:00Z"));
  for (let i = 0; i < 11; i++) w.str(`link${i}`);
  w.str("location");
  const credits = v2610 ? 14 : 13;
  for (let i = 0; i < credits; i++) w.str(`credit${i}`);
  const charters = v2610 ? 16 : 12;
  for (let i = 0; i < charters; i++) w.str(`charter${i}`);
  w.i64(BigInt(170)).i64(BigInt(-1)).i32(116); // hopo, sustain, overdrive note

  // IniSubEntry
  w.str("bg.png").str("video.mp4").str("album.png");
  if (v2610) w.str("song.ogg");
  return w;
}

function buildCache(version: number, songs: SongSpec[]): File {
  const w = new Writer().i32(version).bool(false);
  const categories = [
    songs.map((s) => s.title),
    songs.map((s) => s.artist),
    songs.map(() => "x"), // albums
    songs.map(() => "x"), // genres
    songs.map(() => "x"), // subgenres
    songs.map(() => "1999"), // years
    songs.map(() => "x"), // charters
    songs.map(() => "x"), // playlists
    songs.map(() => "x"), // sources
  ];
  for (const strings of categories) {
    const cat = new Writer().i32(strings.length);
    for (const s of strings) cat.str(s);
    w.node(cat);
  }
  w.i32(0).i32(0).i32(0); // update dirs, upgrade dirs, upgrade CONs

  const dir = new Writer().str("/songs");
  dir.i32(songs.length);
  songs.forEach((s, i) =>
    dir.node(s.broken ? new Writer().u8(1) : writeSong(version, s, i)),
  );
  dir.i32(0); // no .sng entries
  w.i32(1).node(dir);

  w.i32(0); // CON groups
  return new File([new Uint8Array(w.toArray())], "songcache.bin");
}

const SONGS: SongSpec[] = [
  {
    dir: "Artist - Song",
    format: ChartFormat.Chart,
    chartFileName: "notes.chart",
    title: "Song",
    artist: "Artist",
  },
  {
    dir: "Karaoke",
    format: ChartFormat.UltraStar,
    chartFileName: "Singer - Tune.txt",
    title: "Tune",
    artist: "Singer",
  },
];

describe("readYargCache", () => {
  it("reads the YARG v0.15 layout (26_04_28_00) into flat records", async () => {
    const { songs, skipped } = await readYargCache(
      buildCache(CACHE_VERSION_V0_15, SONGS),
    );

    expect(skipped).toBe(0);
    expect(songs).toHaveLength(2);
    expect(songs[0]).toMatchObject({
      title: "Song",
      artist: "Artist",
      year: 1999,
      lengthMs: 180000,
      kind: "ini",
      location: "/songs/Artist - Song",
    });
    expect(songs[0].hash).toBe("01".repeat(20));
    expect(songs[1].hash).toBe("02".repeat(20));
    // internals are not part of the record
    expect(Object.keys(songs[0])).not.toContain("_metadata");
  });

  it("reads the YARG.Core 26_10_28_00 layout", async () => {
    const { songs } = await readYargCache(
      buildCache(CACHE_VERSION_26_10_28, SONGS),
    );

    expect(songs.map((s) => s.title)).toEqual(["Song", "Tune"]);
    expect(songs[1].artist).toBe("Singer");
    expect(songs[1].kind).toBe("ini");
  });

  it("applies the best-variant fallback once", async () => {
    const { songs } = await readYargCache(
      buildCache(CACHE_VERSION_26_10_28, [
        {
          ...SONGS[0],
          parts: {
            [PART.SixFretGuitar]: 3, // no five fret: falls back to six fret
            [PART.FiveFretBass]: 5,
            [PART.ProDrums]: 2, // only pro drums
            [PART.LeadVocals]: 4,
          },
        },
        {
          ...SONGS[1],
          parts: {
            [PART.FiveFretGuitar]: 6,
            [PART.SixFretGuitar]: 1, // five fret wins
            [PART.HarmonyVocals]: 0,
            [PART.Keys]: 0, // intensity 0 still counts as present
          },
        },
      ]),
    );

    expect(songs[0].instruments).toEqual({
      guitar: 3,
      bass: 5,
      drums: 2,
      keys: null,
      vocals: 4,
    });
    expect(songs[0].vocalParts).toBe(1);
    expect(songs[1].instruments.guitar).toBe(6);
    expect(songs[1].instruments.keys).toBe(0);
    expect(songs[1].instruments.vocals).toBe(0);
    expect(songs[1].vocalParts).toBe(2);
    // a song without parts has none
    const { songs: bare } = await readYargCache(
      buildCache(CACHE_VERSION_26_10_28, SONGS),
    );
    expect(bare[0].instruments).toEqual({
      guitar: null,
      bass: null,
      drums: null,
      keys: null,
      vocals: null,
    });
    expect(bare[0].vocalParts).toBeNull();
  });

  it("tells charted parts by their subtracks, not by the ini rating", async () => {
    const { songs } = await readYargCache(
      buildCache(CACHE_VERSION_26_10_28, [
        {
          // charted everywhere, but the song.ini has no diff_* at all
          ...SONGS[0],
          parts: {
            [PART.FiveFretGuitar]: -1,
            [PART.FiveFretBass]: -1,
            [PART.FourLaneDrums]: -1,
            [PART.ProDrums]: -1,
            [PART.LeadVocals]: -1,
          },
        },
        {
          // only 5-lane drums charted; diff_drums copied to the other variants
          ...SONGS[1],
          parts: { [PART.FiveLaneDrums]: 1, [PART.FiveFretGuitar]: 2 },
          ratedOnly: {
            [PART.FourLaneDrums]: 1,
            [PART.ProDrums]: 1,
            [PART.EliteDrums]: 1,
            [PART.HarmonyVocals]: 1,
            [PART.Keys]: 3,
          },
        },
      ]),
    );

    expect(songs[0].instruments).toEqual({
      guitar: 0,
      bass: 0,
      drums: 0,
      keys: null,
      vocals: 0,
    });
    expect(songs[0].vocalParts).toBe(1);

    expect(songs[1].instruments).toEqual({
      guitar: 2,
      bass: null,
      drums: 1,
      keys: null, // rated but not charted
      vocals: null,
    });
    expect(songs[1].vocalParts).toBeNull();
  });

  it("counts entries that fail to parse as skipped and keeps the rest", async () => {
    const { songs, skipped } = await readYargCache(
      buildCache(CACHE_VERSION_26_10_28, [
        SONGS[0],
        { ...SONGS[1], broken: true },
      ]),
    );
    expect(skipped).toBe(1);
    expect(songs.map((s) => s.title)).toEqual(["Song"]);
  });

  it("rejects other cache versions as unsupported_version", async () => {
    const error = await readYargCache(buildCache(25010100, SONGS)).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(CacheReadError);
    const e = error as CacheReadError;
    expect(e.kind).toBe("unsupported_version");
    expect(e.found).toBe("25_01_01_00");
    expect(e.expected).toBe("26_04_28_00, 26_10_28_00");
  });

  it("reports a truncated or empty file as corrupt, not as zero songs", async () => {
    const full = buildCache(CACHE_VERSION_26_10_28, SONGS);
    const bytes = new Uint8Array(await full.arrayBuffer());
    const truncated = new File([bytes.slice(0, 80)], "songcache.bin");

    for (const file of [truncated, new File([], "songcache.bin")]) {
      const error = await readYargCache(file).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CacheReadError);
      expect((error as CacheReadError).kind).toBe("corrupt");
    }
  });
});
