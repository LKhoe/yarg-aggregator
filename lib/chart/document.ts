import type { ChartData, Difficulty, Instrument, LyricEvent, Note, Phrase, Section, Track, TrackKey } from "./types";

// The chart document model: every edit is an EditAction applied by the pure
// applyAction, and historyReducer wraps it with undo/redo.

export type EditAction =
  | { type: "ADD_NOTE"; track: TrackKey; note: Note }
  | { type: "DELETE_NOTES"; track: TrackKey; ids: string[] }
  | {
      type: "MOVE_NOTES";
      track: TrackKey;
      ids: string[];
      deltaTick: number;
      deltaFret: number;
    }
  | { type: "RESIZE_NOTE"; track: TrackKey; id: string; newLength: number }
  | { type: "UPDATE_NOTE"; track: TrackKey; note: Note }
  // Absolute positions (note drag: computed from the drag origin, so clamping is lossless)
  | { type: "SET_NOTE_POSITIONS"; track: TrackKey; positions: NotePosition[] }
  | { type: "SET_CHART"; chart: ChartData }
  // BPM / Tempo map
  | { type: "ADD_BPM"; tick: number; bpm: number }
  | { type: "DELETE_BPM"; tick: number }
  | { type: "ADD_TIME_SIGNATURE"; tick: number; numerator: number; denominator: number }
  | { type: "DELETE_TIME_SIGNATURE"; tick: number }
  // Ruler drags (the events at tick 0 stay put: the tempo map starts there)
  | { type: "MOVE_BPM"; from: number; to: number }
  | { type: "MOVE_TIME_SIGNATURE"; from: number; to: number }
  | { type: "MOVE_SECTION"; id: string; tick: number }
  // Phrases
  | { type: "ADD_PHRASE"; track: TrackKey; phrase: Phrase }
  | { type: "DELETE_PHRASE"; track: TrackKey; id: string }
  | { type: "RESIZE_PHRASE"; track: TrackKey; id: string; newLength: number }
  // Note flags
  | { type: "TOGGLE_NOTE_FLAG"; track: TrackKey; ids: string[]; flag: "forceHopo" | "forceStrum" | "tap" | "open" | "cymbal" | "accent" | "ghost" | "doubleKick" }
  // Anchored BPM
  | { type: "TOGGLE_BPM_ANCHOR"; tick: number }
  // Sections
  | { type: "ADD_SECTION"; section: Section }
  | { type: "RENAME_SECTION"; id: string; name: string }
  | { type: "DELETE_SECTION"; id: string }
  // Lyrics
  | { type: "SET_LYRICS"; lyrics: LyricEvent[] }
  // Copy/paste
  | { type: "PASTE_NOTES"; track: TrackKey; notes: Note[] }
  // Auto-reduce / track replacement / new empty track
  | { type: "SET_TRACK"; trackKey: TrackKey; track: Track }
  | { type: "SET_METADATA"; metadata: ChartData["metadata"] };

export interface NotePosition {
  id: string;
  tick: number;
  fret: number;
}

// Vocals use MIDI pitches (36–83, plus 96/97 percussion); everything else uses fret 0–4
export function clampFret(instrument: Instrument, fret: number): number {
  const isVocals =
    instrument === "Vocals" || instrument === "Harmony1" || instrument === "Harmony2" || instrument === "Harmony3";
  if (!isVocals) return Math.max(0, Math.min(4, fret));
  return fret >= 84 ? Math.min(97, Math.max(96, fret)) : Math.max(36, Math.min(83, fret));
}

export function emptyTrack(difficulty: Difficulty, instrument: Instrument): Track {
  return { difficulty, instrument, notes: [], phrases: [] };
}

// Next/previous grid line from `tick` (an off-grid tick moves to the nearest line in that direction)
export function gridStep(tick: number, gridTicks: number, direction: 1 | -1): number {
  const index = tick / gridTicks;
  const next = direction === 1 ? Math.floor(index + 1e-6) + 1 : Math.ceil(index - 1e-6) - 1;
  return Math.max(0, next * gridTicks);
}

// Next/previous measure line from `tick`, following time signature changes
export function measureStep(chart: ChartData, tick: number, direction: 1 | -1): number {
  const resolution = chart.metadata.resolution || 192;
  const sigs = [...chart.syncTrack.timeSignatures].sort((a, b) => a.tick - b.tick);
  // Going back from a signature change, measure with the signature before it
  const probe = direction === 1 ? tick : tick - 1;
  let sig = { tick: 0, numerator: 4, denominator: 4 };
  for (const s of sigs) {
    if (s.tick <= probe) sig = s;
    else break;
  }
  const measureTicks = (resolution * 4 * sig.numerator) / sig.denominator;
  const target = sig.tick + gridStep(tick - sig.tick, measureTicks, direction);
  if (direction === 1) {
    const nextSig = sigs.find((s) => s.tick > tick);
    if (nextSig && nextSig.tick < target) return nextSig.tick;
  }
  return Math.max(0, Math.round(target));
}

export function applyAction(chart: ChartData, action: EditAction): ChartData {
  switch (action.type) {
    case "SET_CHART":
      return action.chart;

    case "ADD_NOTE": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      const notes = [...track.notes, action.note].sort(
        (a, b) => a.tick - b.tick
      );
      return {
        ...chart,
        tracks: { ...chart.tracks, [action.track]: { ...track, notes } },
      };
    }

    case "DELETE_NOTES": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      const idSet = new Set(action.ids);
      return {
        ...chart,
        tracks: {
          ...chart.tracks,
          [action.track]: {
            ...track,
            notes: track.notes.filter((n) => !idSet.has(n.id)),
          },
        },
      };
    }

    case "MOVE_NOTES": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      const idSet = new Set(action.ids);
      const notes = track.notes.map((n) => {
        if (!idSet.has(n.id)) return n;
        return {
          ...n,
          tick: Math.max(0, n.tick + action.deltaTick),
          fret: clampFret(track.instrument, n.fret + action.deltaFret),
        };
      });
      notes.sort((a, b) => a.tick - b.tick);
      return {
        ...chart,
        tracks: { ...chart.tracks, [action.track]: { ...track, notes } },
      };
    }

    case "SET_NOTE_POSITIONS": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      const byId = new Map(action.positions.map((p) => [p.id, p]));
      const notes = track.notes.map((n) => {
        const p = byId.get(n.id);
        if (!p) return n;
        return { ...n, tick: Math.max(0, p.tick), fret: clampFret(track.instrument, p.fret) };
      });
      notes.sort((a, b) => a.tick - b.tick);
      return {
        ...chart,
        tracks: { ...chart.tracks, [action.track]: { ...track, notes } },
      };
    }

    case "RESIZE_NOTE": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      return {
        ...chart,
        tracks: {
          ...chart.tracks,
          [action.track]: {
            ...track,
            notes: track.notes.map((n) =>
              n.id === action.id ? { ...n, length: Math.max(0, action.newLength) } : n
            ),
          },
        },
      };
    }

    case "UPDATE_NOTE": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      return {
        ...chart,
        tracks: {
          ...chart.tracks,
          [action.track]: {
            ...track,
            // Merge so fields the caller didn't send (flags) survive the edit
            notes: track.notes
              .map((n) => (n.id === action.note.id ? { ...n, ...action.note } : n))
              .sort((a, b) => a.tick - b.tick),
          },
        },
      };
    }

    case "ADD_BPM": {
      const events = chart.syncTrack.bpmEvents.filter((e) => e.tick !== action.tick);
      events.push({ tick: action.tick, bpm: action.bpm });
      events.sort((a, b) => a.tick - b.tick);
      return { ...chart, syncTrack: { ...chart.syncTrack, bpmEvents: events } };
    }

    case "DELETE_BPM": {
      const events = chart.syncTrack.bpmEvents.filter((e) => e.tick !== action.tick);
      // Always keep at least one BPM event at tick 0
      if (events.length === 0) events.push({ tick: 0, bpm: 120 });
      return { ...chart, syncTrack: { ...chart.syncTrack, bpmEvents: events } };
    }

    case "ADD_TIME_SIGNATURE": {
      const sigs = chart.syncTrack.timeSignatures.filter((e) => e.tick !== action.tick);
      sigs.push({ tick: action.tick, numerator: action.numerator, denominator: action.denominator });
      sigs.sort((a, b) => a.tick - b.tick);
      return { ...chart, syncTrack: { ...chart.syncTrack, timeSignatures: sigs } };
    }

    case "DELETE_TIME_SIGNATURE": {
      const sigs = chart.syncTrack.timeSignatures.filter((e) => e.tick !== action.tick);
      return { ...chart, syncTrack: { ...chart.syncTrack, timeSignatures: sigs } };
    }

    case "MOVE_BPM": {
      const moved = chart.syncTrack.bpmEvents.find((e) => e.tick === action.from);
      if (!moved || action.from === 0 || action.to <= 0 || action.to === action.from) return chart;
      const events = chart.syncTrack.bpmEvents.filter((e) => e.tick !== action.from && e.tick !== action.to);
      events.push({ ...moved, tick: action.to });
      events.sort((a, b) => a.tick - b.tick);
      return { ...chart, syncTrack: { ...chart.syncTrack, bpmEvents: events } };
    }

    case "MOVE_TIME_SIGNATURE": {
      const moved = chart.syncTrack.timeSignatures.find((e) => e.tick === action.from);
      if (!moved || action.from === 0 || action.to <= 0 || action.to === action.from) return chart;
      const sigs = chart.syncTrack.timeSignatures.filter((e) => e.tick !== action.from && e.tick !== action.to);
      sigs.push({ ...moved, tick: action.to });
      sigs.sort((a, b) => a.tick - b.tick);
      return { ...chart, syncTrack: { ...chart.syncTrack, timeSignatures: sigs } };
    }

    case "MOVE_SECTION": {
      const sections = (chart.sections ?? [])
        .map((s) => (s.id === action.id ? { ...s, tick: Math.max(0, action.tick) } : s))
        .sort((a, b) => a.tick - b.tick);
      return { ...chart, sections };
    }

    case "ADD_PHRASE": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      const phrases = [...track.phrases, action.phrase].sort((a, b) => a.tick - b.tick);
      return {
        ...chart,
        tracks: { ...chart.tracks, [action.track]: { ...track, phrases } },
      };
    }

    case "DELETE_PHRASE": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      return {
        ...chart,
        tracks: {
          ...chart.tracks,
          [action.track]: {
            ...track,
            phrases: track.phrases.filter((p) => p.id !== action.id),
          },
        },
      };
    }

    case "RESIZE_PHRASE": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      return {
        ...chart,
        tracks: {
          ...chart.tracks,
          [action.track]: {
            ...track,
            phrases: track.phrases.map((p) =>
              p.id === action.id ? { ...p, length: Math.max(0, action.newLength) } : p
            ),
          },
        },
      };
    }

    case "TOGGLE_NOTE_FLAG": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      const idSet = new Set(action.ids);
      const notes = track.notes.map((n) => {
        if (!idSet.has(n.id)) return n;
        const flags = { ...(n.flags ?? {}) };
        flags[action.flag] = !flags[action.flag];
        // Clean up false values
        if (!flags[action.flag]) delete flags[action.flag];
        return { ...n, flags: Object.keys(flags).length > 0 ? flags : undefined };
      });
      return {
        ...chart,
        tracks: { ...chart.tracks, [action.track]: { ...track, notes } },
      };
    }

    case "ADD_SECTION": {
      const sections = [...(chart.sections ?? []), action.section].sort((a, b) => a.tick - b.tick);
      return { ...chart, sections };
    }

    case "RENAME_SECTION": {
      const sections = (chart.sections ?? []).map((s) =>
        s.id === action.id ? { ...s, name: action.name } : s
      );
      return { ...chart, sections };
    }

    case "DELETE_SECTION": {
      const sections = (chart.sections ?? []).filter((s) => s.id !== action.id);
      return { ...chart, sections };
    }

    case "SET_LYRICS":
      return { ...chart, lyrics: action.lyrics };

    case "PASTE_NOTES": {
      const track = chart.tracks[action.track];
      if (!track) return chart;
      const notes = [...track.notes, ...action.notes].sort((a, b) => a.tick - b.tick);
      return {
        ...chart,
        tracks: { ...chart.tracks, [action.track]: { ...track, notes } },
      };
    }

    case "SET_METADATA":
      return { ...chart, metadata: action.metadata };

    case "SET_TRACK": {
      return {
        ...chart,
        tracks: { ...chart.tracks, [action.trackKey]: action.track },
      };
    }

    case "TOGGLE_BPM_ANCHOR": {
      const events = chart.syncTrack.bpmEvents.map((e) =>
        e.tick === action.tick ? { ...e, anchor: !e.anchor } : e
      );
      return { ...chart, syncTrack: { ...chart.syncTrack, bpmEvents: events } };
    }

    default:
      return chart;
  }
}

// ─────────────────────── History reducer ─────────────────────────

export const HISTORY_LIMIT = 100;

export interface HistoryState {
  past: ChartData[];
  present: ChartData;
  future: ChartData[];
  // Gesture of the last DO; consecutive DOs with the same key share one undo step
  coalesceKey: string | null;
}

export type HistoryAction =
  // coalesceKey: id of a mouse gesture (drag, resize) that dispatches on every move
  | { type: "DO"; action: EditAction; coalesceKey?: string }
  | { type: "UNDO" }
  | { type: "REDO" };

export const INITIAL_CHART: ChartData = {
  metadata: {
    name: "",
    artist: "",
    album: "",
    year: "",
    charter: "",
    resolution: 192,
    offset: 0,
    genre: "",
  },
  syncTrack: {
    bpmEvents: [{ tick: 0, bpm: 120 }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  },
  events: [],
  sections: [],
  lyrics: [],
  tracks: {},
};

export function historyReducer(
  state: HistoryState,
  action: HistoryAction
): HistoryState {
  switch (action.type) {
    case "DO": {
      const next = applyAction(state.present, action.action);
      if (next === state.present) return state;
      if (action.coalesceKey && action.coalesceKey === state.coalesceKey) {
        return { ...state, present: next, future: [] };
      }
      return {
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), state.present],
        present: next,
        future: [],
        coalesceKey: action.coalesceKey ?? null,
      };
    }
    case "UNDO": {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future.slice(0, HISTORY_LIMIT - 1)],
        coalesceKey: null,
      };
    }
    case "REDO": {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), state.present],
        present: next,
        future: state.future.slice(1),
        coalesceKey: null,
      };
    }
    default:
      return state;
  }
}
