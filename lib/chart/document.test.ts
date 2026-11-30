import { describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  INITIAL_CHART,
  applyAction,
  clampFret,
  gridStep,
  historyReducer,
  measureStep,
  type EditAction,
  type HistoryState,
} from "./document";
import type { ChartData, Note } from "./types";
import { emptyChart } from "./test-helpers";

const note = (id: string, tick: number, fret = 0, length = 0): Note => ({ id, tick, fret, length });

function chartWith(notes: Note[], instrument: "Single" | "Vocals" = "Single"): ChartData {
  const c = emptyChart({
    bpmEvents: [{ tick: 0, bpm: 120 }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  });
  const key = instrument === "Single" ? "ExpertSingle" : "ExpertVocals";
  c.tracks[key] = { difficulty: "Expert", instrument, notes, phrases: [] };
  return c;
}
const notesOf = (c: ChartData, key: "ExpertSingle" | "ExpertVocals" = "ExpertSingle") => c.tracks[key]!.notes;

describe("applyAction: notes", () => {
  const base = chartWith([note("a", 100, 1), note("b", 200, 2)]);

  it("ADD_NOTE keeps notes sorted", () => {
    const next = applyAction(base, { type: "ADD_NOTE", track: "ExpertSingle", note: note("c", 150) });
    expect(notesOf(next).map((n) => n.id)).toEqual(["a", "c", "b"]);
    expect(notesOf(base)).toHaveLength(2); // immutable
  });

  it("returns the same chart for a missing track", () => {
    expect(applyAction(base, { type: "ADD_NOTE", track: "HardSingle", note: note("x", 1) })).toBe(base);
    expect(applyAction(base, { type: "DELETE_NOTES", track: "HardSingle", ids: ["a"] })).toBe(base);
  });

  it("DELETE_NOTES removes by id", () => {
    const next = applyAction(base, { type: "DELETE_NOTES", track: "ExpertSingle", ids: ["a"] });
    expect(notesOf(next).map((n) => n.id)).toEqual(["b"]);
  });

  it("MOVE_NOTES clamps tick at 0 and fret to 0-4, and re-sorts", () => {
    const next = applyAction(base, { type: "MOVE_NOTES", track: "ExpertSingle", ids: ["b"], deltaTick: -500, deltaFret: 9 });
    expect(notesOf(next).map((n) => [n.id, n.tick, n.fret])).toEqual([["b", 0, 4], ["a", 100, 1]]);
  });

  it("MOVE_NOTES clamps vocal pitches to their ranges", () => {
    const v = chartWith([note("p", 0, 40), note("q", 10, 96)], "Vocals");
    const down = applyAction(v, { type: "MOVE_NOTES", track: "ExpertVocals", ids: ["p"], deltaTick: 0, deltaFret: -100 });
    expect(notesOf(down, "ExpertVocals")[0].fret).toBe(36);
    const up = applyAction(v, { type: "MOVE_NOTES", track: "ExpertVocals", ids: ["q"], deltaTick: 0, deltaFret: 10 });
    expect(notesOf(up, "ExpertVocals")[1].fret).toBe(97);
  });

  it("SET_NOTE_POSITIONS sets absolute positions", () => {
    const next = applyAction(base, {
      type: "SET_NOTE_POSITIONS",
      track: "ExpertSingle",
      positions: [{ id: "a", tick: 300, fret: 3 }, { id: "zzz", tick: 1, fret: 1 }],
    });
    expect(notesOf(next).map((n) => [n.id, n.tick, n.fret])).toEqual([["b", 200, 2], ["a", 300, 3]]);
  });

  it("RESIZE_NOTE never goes negative", () => {
    const next = applyAction(base, { type: "RESIZE_NOTE", track: "ExpertSingle", id: "a", newLength: -5 });
    expect(notesOf(next)[0].length).toBe(0);
  });

  it("UPDATE_NOTE merges so flags survive", () => {
    const flagged = chartWith([{ ...note("a", 100), flags: { tap: true } }]);
    const next = applyAction(flagged, { type: "UPDATE_NOTE", track: "ExpertSingle", note: note("a", 50, 2) });
    expect(notesOf(next)[0]).toMatchObject({ tick: 50, fret: 2, flags: { tap: true } });
  });

  it("TOGGLE_NOTE_FLAG toggles on and cleans up when off", () => {
    const on = applyAction(base, { type: "TOGGLE_NOTE_FLAG", track: "ExpertSingle", ids: ["a"], flag: "forceHopo" });
    expect(notesOf(on)[0].flags).toEqual({ forceHopo: true });
    const off = applyAction(on, { type: "TOGGLE_NOTE_FLAG", track: "ExpertSingle", ids: ["a"], flag: "forceHopo" });
    expect(notesOf(off)[0].flags).toBeUndefined();
  });

  it("PASTE_NOTES appends sorted", () => {
    const next = applyAction(base, { type: "PASTE_NOTES", track: "ExpertSingle", notes: [note("n", 0), note("m", 250)] });
    expect(notesOf(next).map((n) => n.id)).toEqual(["n", "a", "b", "m"]);
  });
});

describe("applyAction: tempo map", () => {
  const base = emptyChart({
    bpmEvents: [{ tick: 0, bpm: 120 }, { tick: 768, bpm: 140 }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }, { tick: 768, numerator: 3, denominator: 4 }],
  });

  it("ADD_BPM replaces an event at the same tick and sorts", () => {
    const next = applyAction(base, { type: "ADD_BPM", tick: 384, bpm: 100 });
    expect(next.syncTrack.bpmEvents.map((e) => e.tick)).toEqual([0, 384, 768]);
    const replaced = applyAction(base, { type: "ADD_BPM", tick: 768, bpm: 90 });
    expect(replaced.syncTrack.bpmEvents).toEqual([{ tick: 0, bpm: 120 }, { tick: 768, bpm: 90 }]);
  });

  it("DELETE_BPM always leaves a tempo at tick 0", () => {
    const only = emptyChart({ bpmEvents: [{ tick: 0, bpm: 90 }] });
    expect(applyAction(only, { type: "DELETE_BPM", tick: 0 }).syncTrack.bpmEvents).toEqual([{ tick: 0, bpm: 120 }]);
  });

  it("time signatures add/delete", () => {
    const added = applyAction(base, { type: "ADD_TIME_SIGNATURE", tick: 384, numerator: 6, denominator: 8 });
    expect(added.syncTrack.timeSignatures.map((e) => e.tick)).toEqual([0, 384, 768]);
    const deleted = applyAction(base, { type: "DELETE_TIME_SIGNATURE", tick: 768 });
    expect(deleted.syncTrack.timeSignatures).toHaveLength(1);
  });

  it("MOVE_BPM / MOVE_TIME_SIGNATURE never move the tick 0 event or onto 0", () => {
    expect(applyAction(base, { type: "MOVE_BPM", from: 0, to: 100 })).toBe(base);
    expect(applyAction(base, { type: "MOVE_BPM", from: 768, to: 0 })).toBe(base);
    expect(applyAction(base, { type: "MOVE_BPM", from: 999, to: 100 })).toBe(base);
    expect(applyAction(base, { type: "MOVE_BPM", from: 768, to: 768 })).toBe(base);
    expect(applyAction(base, { type: "MOVE_BPM", from: 768, to: 400 }).syncTrack.bpmEvents).toEqual([
      { tick: 0, bpm: 120 }, { tick: 400, bpm: 140 },
    ]);
    expect(applyAction(base, { type: "MOVE_TIME_SIGNATURE", from: 0, to: 5 })).toBe(base);
    expect(applyAction(base, { type: "MOVE_TIME_SIGNATURE", from: 768, to: 400 }).syncTrack.timeSignatures[1])
      .toEqual({ tick: 400, numerator: 3, denominator: 4 });
  });

  it("MOVE_BPM onto an existing event replaces it", () => {
    const three = emptyChart({ bpmEvents: [{ tick: 0, bpm: 100 }, { tick: 100, bpm: 110 }, { tick: 200, bpm: 120 }] });
    expect(applyAction(three, { type: "MOVE_BPM", from: 100, to: 200 }).syncTrack.bpmEvents).toEqual([
      { tick: 0, bpm: 100 }, { tick: 200, bpm: 110 },
    ]);
  });

  it("TOGGLE_BPM_ANCHOR flips the anchor", () => {
    const a = applyAction(base, { type: "TOGGLE_BPM_ANCHOR", tick: 768 });
    expect(a.syncTrack.bpmEvents[1].anchor).toBe(true);
    expect(applyAction(a, { type: "TOGGLE_BPM_ANCHOR", tick: 768 }).syncTrack.bpmEvents[1].anchor).toBe(false);
  });
});

describe("applyAction: phrases, sections, lyrics, whole-chart", () => {
  const base = chartWith([]);

  it("phrases add/resize/delete", () => {
    const p = { id: "p1", tick: 10, length: 50, type: "starPower" as const };
    const added = applyAction(base, { type: "ADD_PHRASE", track: "ExpertSingle", phrase: p });
    expect(added.tracks.ExpertSingle!.phrases).toEqual([p]);
    const resized = applyAction(added, { type: "RESIZE_PHRASE", track: "ExpertSingle", id: "p1", newLength: -1 });
    expect(resized.tracks.ExpertSingle!.phrases[0].length).toBe(0);
    expect(applyAction(resized, { type: "DELETE_PHRASE", track: "ExpertSingle", id: "p1" }).tracks.ExpertSingle!.phrases).toEqual([]);
  });

  it("sections add/rename/move/delete", () => {
    const s = (id: string, tick: number) => ({ id, tick, name: id, type: "section" as const });
    let c = applyAction(base, { type: "ADD_SECTION", section: s("b", 200) });
    c = applyAction(c, { type: "ADD_SECTION", section: s("a", 100) });
    expect(c.sections.map((x) => x.id)).toEqual(["a", "b"]);
    c = applyAction(c, { type: "RENAME_SECTION", id: "a", name: "Intro" });
    expect(c.sections[0].name).toBe("Intro");
    c = applyAction(c, { type: "MOVE_SECTION", id: "a", tick: 300 });
    expect(c.sections.map((x) => [x.id, x.tick])).toEqual([["b", 200], ["a", 300]]);
    c = applyAction(c, { type: "MOVE_SECTION", id: "a", tick: -4 });
    expect(c.sections[0]).toMatchObject({ id: "a", tick: 0 });
    c = applyAction(c, { type: "DELETE_SECTION", id: "a" });
    expect(c.sections.map((x) => x.id)).toEqual(["b"]);
  });

  it("SET_LYRICS, SET_METADATA, SET_TRACK, SET_CHART", () => {
    expect(applyAction(base, { type: "SET_LYRICS", lyrics: [{ id: "l", tick: 1, text: "la" }] }).lyrics).toHaveLength(1);
    const metadata = { ...base.metadata, name: "New" };
    expect(applyAction(base, { type: "SET_METADATA", metadata }).metadata.name).toBe("New");
    const track = { difficulty: "Easy" as const, instrument: "Drums" as const, notes: [], phrases: [] };
    expect(applyAction(base, { type: "SET_TRACK", trackKey: "EasyDrums", track }).tracks.EasyDrums).toBe(track);
    expect(applyAction(base, { type: "SET_CHART", chart: INITIAL_CHART })).toBe(INITIAL_CHART);
  });
});

describe("clampFret", () => {
  it("clamps by instrument kind", () => {
    expect(clampFret("Single", -3)).toBe(0);
    expect(clampFret("Single", 7)).toBe(4);
    expect(clampFret("Harmony2", 20)).toBe(36);
    expect(clampFret("Vocals", 90)).toBe(96);
    expect(clampFret("Vocals", 200)).toBe(97);
  });
});

describe("history", () => {
  const fresh = (): HistoryState => ({ past: [], present: chartWith([]), future: [], coalesceKey: null });
  const add = (id: string, tick: number): EditAction => ({ type: "ADD_NOTE", track: "ExpertSingle", note: note(id, tick) });
  const ids = (s: HistoryState) => notesOf(s.present).map((n) => n.id);

  it("undo and redo walk the stack", () => {
    let s = historyReducer(fresh(), { type: "DO", action: add("a", 1) });
    s = historyReducer(s, { type: "DO", action: add("b", 2) });
    expect(ids(s)).toEqual(["a", "b"]);
    s = historyReducer(s, { type: "UNDO" });
    expect(ids(s)).toEqual(["a"]);
    s = historyReducer(s, { type: "UNDO" });
    expect(ids(s)).toEqual([]);
    expect(historyReducer(s, { type: "UNDO" })).toBe(s);
    s = historyReducer(s, { type: "REDO" });
    s = historyReducer(s, { type: "REDO" });
    expect(ids(s)).toEqual(["a", "b"]);
    expect(historyReducer(s, { type: "REDO" })).toBe(s);
  });

  it("a new edit clears the redo stack", () => {
    let s = historyReducer(fresh(), { type: "DO", action: add("a", 1) });
    s = historyReducer(s, { type: "UNDO" });
    s = historyReducer(s, { type: "DO", action: add("b", 2) });
    expect(s.future).toEqual([]);
  });

  it("a no-op action does not create an undo step", () => {
    const s = fresh();
    expect(historyReducer(s, { type: "DO", action: { type: "DELETE_NOTES", track: "HardSingle", ids: [] } })).toBe(s);
  });

  it("actions with the same coalesce key share one undo step", () => {
    const move = (d: number): EditAction => ({ type: "MOVE_NOTES", track: "ExpertSingle", ids: ["a"], deltaTick: d, deltaFret: 0 });
    let s = historyReducer(fresh(), { type: "DO", action: add("a", 0) });
    s = historyReducer(s, { type: "DO", action: move(10), coalesceKey: "g1" });
    s = historyReducer(s, { type: "DO", action: move(10), coalesceKey: "g1" });
    expect(notesOf(s.present)[0].tick).toBe(20);
    expect(s.past).toHaveLength(2);
    // a different gesture starts a new step
    s = historyReducer(s, { type: "DO", action: move(5), coalesceKey: "g2" });
    expect(s.past).toHaveLength(3);
    // one undo reverts the whole g2 gesture only
    s = historyReducer(s, { type: "UNDO" });
    expect(notesOf(s.present)[0].tick).toBe(20);
    // undo resets the key: the same key afterwards is a new step
    s = historyReducer(s, { type: "DO", action: move(1), coalesceKey: "g2" });
    expect(s.past).toHaveLength(3);
  });

  it("keeps at most HISTORY_LIMIT undo steps", () => {
    let s = fresh();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) s = historyReducer(s, { type: "DO", action: add(`n${i}`, i) });
    expect(s.past).toHaveLength(HISTORY_LIMIT);
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) s = historyReducer(s, { type: "UNDO" });
    expect(s.future.length).toBeLessThanOrEqual(HISTORY_LIMIT);
    expect(ids(s)).toHaveLength(20);
  });
});

describe("grid navigation", () => {
  it("gridStep moves to the next/previous line, also from off-grid", () => {
    expect(gridStep(0, 48, 1)).toBe(48);
    expect(gridStep(48, 48, 1)).toBe(96);
    expect(gridStep(50, 48, 1)).toBe(96);
    expect(gridStep(50, 48, -1)).toBe(48);
    expect(gridStep(48, 48, -1)).toBe(0);
    expect(gridStep(0, 48, -1)).toBe(0);
  });

  it("measureStep follows time signature changes", () => {
    const c = emptyChart({
      timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }, { tick: 768, numerator: 3, denominator: 4 }],
    });
    expect(measureStep(c, 0, 1)).toBe(768);
    expect(measureStep(c, 768, 1)).toBe(768 + 576);
    expect(measureStep(c, 768, -1)).toBe(0);
    expect(measureStep(c, 1344, -1)).toBe(768);
    // a signature change sooner than the next measure line wins
    expect(measureStep(c, 700, 1)).toBe(768);
  });
});
