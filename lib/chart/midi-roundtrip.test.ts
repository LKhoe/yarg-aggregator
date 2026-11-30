import { describe, expect, it } from "vitest";
import { parseMidi } from "./parser-midi";
import { serializeMidi } from "./serializer-midi";
import { autoReduceDifficulty } from "./auto-reduce";
import { buildTempoMap } from "./tempo-utils";
import { emptyChart } from "./test-helpers";
import type { ChartData, Note, Track } from "./types";

const note = (id: string, tick: number, fret: number, length = 0): Note => ({ id, tick, fret, length });
// The serializer writes zero-length notes as 1 tick long
const strip = (notes: Note[]) => notes.map(({ tick, fret, length }) => ({ tick, fret, length: Math.max(1, length) }));

function sampleChart(): ChartData {
  // serializeMidi never writes the chart's resolution: the file is always 480 ppq (the Midi default),
  // so only a 480-resolution chart round-trips with its timing intact.
  const c = emptyChart({
    bpmEvents: [{ tick: 0, bpm: 120 }, { tick: 1536, bpm: 90 }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }, { tick: 768, numerator: 3, denominator: 4 }],
  });
  c.metadata.resolution = 480;
  c.tracks.ExpertSingle = {
    difficulty: "Expert",
    instrument: "Single",
    notes: [note("1", 0, 0), note("2", 192, 2, 96), note("3", 384, 4), note("4", 384, 1)],
    phrases: [{ id: "p", tick: 0, length: 400, type: "starPower" }],
  };
  c.tracks.EasySingle = {
    difficulty: "Easy",
    instrument: "Single",
    notes: [note("5", 192, 1), note("6", 576, 3, 48)],
    phrases: [],
  };
  c.tracks.ExpertDrums = {
    difficulty: "Expert",
    instrument: "Drums",
    notes: [note("7", 0, 0), note("8", 192, 1), note("9", 384, 2)],
    phrases: [],
  };
  return c;
}

describe("MIDI parse(serialize(x))", () => {
  const original = sampleChart();
  const parsed = parseMidi(serializeMidi(original).slice().buffer as ArrayBuffer);

  it("keeps resolution and tempo map", () => {
    expect(parsed.metadata.resolution).toBe(480);
    expect(parsed.syncTrack.bpmEvents.map((e) => [e.tick, Math.round(e.bpm)])).toEqual([[0, 120], [1536, 90]]);
    expect(parsed.syncTrack.timeSignatures).toEqual(original.syncTrack.timeSignatures);
  });

  it("keeps notes per difficulty and instrument", () => {
    for (const key of ["ExpertSingle", "EasySingle", "ExpertDrums"] as const) {
      const a = [...original.tracks[key]!.notes].sort((x, y) => x.tick - y.tick || x.fret - y.fret);
      const b = [...parsed.tracks[key]!.notes].sort((x, y) => x.tick - y.tick || x.fret - y.fret);
      expect(strip(b)).toEqual(strip(a));
    }
  });

  it("keeps star power phrases", () => {
    expect(parsed.tracks.ExpertSingle!.phrases.map((p) => [p.tick, p.length, p.type])).toEqual([[0, 400, "starPower"]]);
  });
});

describe("autoReduceDifficulty", () => {
  const source: Track = {
    difficulty: "Expert",
    instrument: "Single",
    notes: [
      { ...note("a", 0, 0), flags: { forceHopo: true, tap: true } },
      note("b", 0, 2),
      note("c", 0, 4),
      note("d", 48, 1),
      note("e", 96, 3),
      note("f", 192, 0),
      note("g", 240, 2),
      note("h", 384, 1),
    ],
    phrases: [{ id: "p", tick: 0, length: 100, type: "starPower" }],
  };
  const tempo = buildTempoMap(emptyChart({ bpmEvents: [{ tick: 0, bpm: 120 }] }));

  it("limits chord size and note count, keeps downbeats", () => {
    const easy = autoReduceDifficulty(source, "Easy", tempo, 192);
    expect(easy.difficulty).toBe("Easy");
    const ticks = easy.notes.map((n) => n.tick);
    expect(new Set(ticks).size).toBe(ticks.length); // chords of 1
    expect(easy.notes.length).toBe(2); // round(8 * 0.25)
    expect(ticks).toContain(0); // measure start is the strongest beat
    expect(easy.notes.every((n) => !n.flags)).toBe(true); // hopo/tap stripped
  });

  it("assigns fresh ids and leaves the source untouched", () => {
    const med = autoReduceDifficulty(source, "Medium", tempo, 192);
    expect(med.notes.every((n) => !source.notes.some((s) => s.id === n.id))).toBe(true);
    expect(med.phrases).toHaveLength(1);
    expect(med.phrases[0].id).not.toBe("p");
    expect(source.notes).toHaveLength(8);
    expect(source.notes[0].flags).toEqual({ forceHopo: true, tap: true });
  });

  it("for an unconfigured target just clones", () => {
    const same = autoReduceDifficulty(source, "Expert", tempo, 192);
    expect(strip(same.notes)).toEqual(strip(source.notes));
  });
});
