import { describe, expect, it } from "vitest";
import { createViewport, depthAt, tickToX, xToTick, yToTickOffset } from "./viewport";

// The formula every component used to copy
const oldVisibleTicks = (resolution: number, zoom: number, renderDistance: number) =>
  ((resolution * 960) / zoom) * renderDistance;

describe("createViewport", () => {
  it.each([
    [192, 120, 1],
    [192, 60, 1],
    [192, 400, 2],
    [480, 120, 0.5],
    [96, 33, 3],
  ])("matches the old formula (res %i, zoom %i, distance %f)", (res, zoom, dist) => {
    const v = createViewport(res, zoom, dist);
    expect(v.visibleTicks).toBe(oldVisibleTicks(res, zoom, dist));
    expect(v).toMatchObject({ resolution: res, zoom, renderDistance: dist });
  });

  it("default zoom shows 8 beats at distance 1", () => {
    expect(createViewport(192, 120, 1).visibleTicks).toBe(192 * 8);
  });

  it("zooming in halves the visible window; render distance scales it", () => {
    const base = createViewport(192, 120, 1).visibleTicks;
    expect(createViewport(192, 240, 1).visibleTicks).toBe(base / 2);
    expect(createViewport(192, 120, 2).visibleTicks).toBe(base * 2);
  });
});

describe("flat mapping", () => {
  it("round-trips tick -> x -> tick", () => {
    for (const vt of [768, 1536, 12000]) {
      for (const tick of [0, 100, 5000, 77777]) {
        const x = tickToX(tick, 4000, vt, 900);
        expect(xToTick(x, 4000, vt, 900)).toBeCloseTo(tick, 6);
      }
    }
  });

  it("puts the playhead at 0 and the far edge at the lane width", () => {
    expect(tickToX(500, 500, 768, 900)).toBe(0);
    expect(tickToX(500 + 768, 500, 768, 900)).toBe(900);
    expect(xToTick(450, 0, 768, 900)).toBe(384);
  });
});

describe("perspective mapping", () => {
  it("depth is 1 at the strike line and shrinks with distance", () => {
    expect(depthAt(0, 1000)).toBe(1);
    expect(depthAt(-50, 1000)).toBe(1);
    expect(depthAt(1000, 1000)).toBeCloseTo(1 / 5);
    expect(depthAt(500, 1000)).toBeGreaterThan(depthAt(1000, 1000));
  });

  it("yToTickOffset inverts depthAt between the horizon and strike line", () => {
    const H = 800;
    const vt = 1536;
    const hy = H * 0.05;
    const sy = H * 0.78;
    for (const dt of [10, 200, 768, 1500]) {
      const depth = depthAt(dt, vt);
      const y = hy + (sy - hy) * depth;
      expect(yToTickOffset(y, H, vt)).toBeCloseTo(dt, 6);
    }
    expect(yToTickOffset(sy + 10, H, vt)).toBe(0);
    expect(yToTickOffset(hy - 10, H, vt)).toBe(vt);
  });
});
