// The visible window of the chart editor: how many ticks fit on screen and how a tick maps to
// a screen position. Shared by the ruler, the vocals lane and the perspective highway.

/** Ticks visible at zoom 1 per resolution unit: visible = resolution * BASE / zoom * renderDistance. */
const VIEWPORT_BASE = 960;

export interface Viewport {
  /** Zoom percentage-like factor (120 is the default; higher shows fewer ticks). */
  zoom: number;
  /** Render distance multiplier (1 = normal; 2 shows twice as far). */
  renderDistance: number;
  /** Ticks per beat of the chart. */
  resolution: number;
  /** How many ticks are visible from the playhead to the far edge. */
  visibleTicks: number;
}

export function createViewport(resolution: number, zoom: number, renderDistance: number): Viewport {
  return { zoom, renderDistance, resolution, visibleTicks: ((resolution * VIEWPORT_BASE) / zoom) * renderDistance };
}

// ── Flat mapping (ruler, vocals lane): linear in ticks ──────────────

/** Screen x of `tick` when the playhead is at x = 0 and the lane is `width` px wide. */
export function tickToX(tick: number, currentTick: number, visibleTicks: number, width: number): number {
  return ((tick - currentTick) / visibleTicks) * width;
}

export function xToTick(x: number, currentTick: number, visibleTicks: number, width: number): number {
  return currentTick + (x / width) * visibleTicks;
}

// ── Perspective mapping (the 3D highway) ────────────────────────────

export const HORIZON_Y_RATIO = 0.05;
export const STRIKE_Y_RATIO = 0.78;
export const PERSP_K = 4.0;

/** Scale (1 at the strike line, shrinking toward the horizon) of a point `tickOffset` ticks ahead. */
export function depthAt(tickOffset: number, visibleTicks: number): number {
  const t = Math.max(0, tickOffset) / visibleTicks;
  return 1 / (1 + PERSP_K * t);
}

/** Inverse of the perspective mapping: ticks ahead of the strike line at screen row `screenY`. */
export function yToTickOffset(screenY: number, height: number, visibleTicks: number): number {
  const hy = height * HORIZON_Y_RATIO;
  const strikeY = height * STRIKE_Y_RATIO;
  const depth = (screenY - hy) / (strikeY - hy);
  if (depth <= 0.001) return visibleTicks;
  if (depth >= 1) return 0;
  return ((1 / depth - 1) / PERSP_K) * visibleTicks;
}
