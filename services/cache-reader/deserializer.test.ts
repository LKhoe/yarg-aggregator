import { describe, expect, it } from "vitest";
import deserializeCache from "./deserializer";
import { CacheVersionError } from "./Song/Cache/CacheHandler";
import {
  CACHE_VERSION_26_10_28,
  CACHE_VERSION_V0_15,
} from "./Song/Cache/CacheReadStrings";
import { ChartFormat } from "./Song/Entries/IniSubEntry";
import { UnpackedIniEntry } from "./Song/Entries/UnpackedIniEntry";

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
}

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
  w.raw(new Uint8Array(42).fill(0xff)); // available parts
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
    ...Array.from({ length: 7 }, () => songs.map(() => "x")),
  ];
  for (const strings of categories) {
    const cat = new Writer().i32(strings.length);
    for (const s of strings) cat.str(s);
    w.node(cat);
  }
  w.i32(0).i32(0).i32(0); // update dirs, upgrade dirs, upgrade CONs

  const dir = new Writer().str("/songs");
  dir.i32(songs.length);
  songs.forEach((s, i) => dir.node(writeSong(version, s, i)));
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

describe("deserializeCache", () => {
  it("reads the YARG v0.15 layout (26_04_28_00)", async () => {
    const entries = (await deserializeCache(
      buildCache(CACHE_VERSION_V0_15, SONGS),
    )) as UnpackedIniEntry[];

    expect(entries).toHaveLength(2);
    expect(entries[0]._metadata.Name).toBe("Song");
    expect(entries[0]._metadata.Artist).toBe("Artist");
    expect(entries[0].ChartFileName).toBe("notes.chart");
    expect(entries[1].ChartFileName).toBe("notes.txt");
    expect(entries[1]._metadata.CharterVocals).toBe("charter11");
    expect(entries[1]._settings.OverdriveMidiNote).toBe(116);
    expect(entries[1].Cover).toBe("album.png");
    expect(entries[1].AudioFile).toBe("");
  });

  it("reads the YARG.Core 26_10_28_00 layout", async () => {
    const entries = (await deserializeCache(
      buildCache(CACHE_VERSION_26_10_28, SONGS),
    )) as UnpackedIniEntry[];

    expect(entries).toHaveLength(2);
    const [chart, ultrastar] = entries;
    expect(chart._metadata.Name).toBe("Song");
    expect(chart.HarmonyChartFileName).toBe("");
    expect(ultrastar._metadata.Name).toBe("Tune");
    expect(ultrastar.ChartFileName).toBe("Singer - Tune.txt");
    expect(ultrastar.HarmonyChartFileName).toBe("duet.txt");

    const m = ultrastar._metadata;
    expect(m.YargGuid).toBe("guid-1");
    expect(m.CleanVocals).toBe(true);
    expect(m.VenueHint).toBe("venue");
    expect(m.VocalGender).toBe(0);
    expect(m.ReleaseDate?.toISOString()).toBe("2001-02-03T00:00:00.000Z");
    expect(m.CreditArrangedBy).toBe("credit1");
    expect(m.CreditBackground).toBe("credit2");
    expect(m.CreditWrittenBy).toBe("credit13");
    expect(m.CharterBass6F).toBe("charter2");
    expect(m.CharterRhythm6F).toBe("charter13");
    expect(m.CharterVocals).toBe("charter15");
    expect(ultrastar._settings.OverdriveMidiNote).toBe(116);
    expect(ultrastar.Cover).toBe("album.png");
    expect(ultrastar.AudioFile).toBe("song.ogg");
  });

  it("rejects other cache versions with the supported list", async () => {
    const error = await deserializeCache(buildCache(25010100, SONGS)).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(CacheVersionError);
    expect((error as CacheVersionError).found).toBe("25_01_01_00");
    expect((error as CacheVersionError).expected).toBe(
      "26_04_28_00, 26_10_28_00",
    );
  });
});
