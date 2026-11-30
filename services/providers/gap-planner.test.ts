import { describe, expect, it } from "vitest";
import type { FetchGap } from "@/types";
import {
  CURSOR_OVERLAP_MS,
  SegmentWalk,
  finalStatus,
  mainSegment,
  nextCursor,
  planCutoff,
  planGapRetries,
  type Segment,
} from "./gap-planner";

const PAGE = 10;
const d = (s: string) => new Date(s);
const seg = (over: Partial<Segment> = {}): Segment => ({
  startPage: 1,
  upperTs: null,
  lowerTs: null,
  isGapRetry: false,
  markAs: "d",
  ...over,
});
const gap = (over: Partial<FetchGap> = {}): FetchGap => ({
  page: 5,
  upperTs: "2026-01-10T00:00:00.000Z",
  lowerTs: "2026-01-05T00:00:00.000Z",
  attempts: 3,
  error: "boom",
  ...over,
});

describe("cutoff and segments", () => {
  it("incremental stops 24h below the cursor", () => {
    const cursor = d("2026-03-10T12:00:00Z");
    expect(planCutoff("incremental", cursor)).toEqual(new Date(cursor.getTime() - CURSOR_OVERLAP_MS));
  });
  it("full runs and a missing cursor read everything", () => {
    expect(planCutoff("full", d("2026-03-10T12:00:00Z"))).toBeNull();
    expect(planCutoff("incremental", null)).toBeNull();
    expect(mainSegment(null)).toMatchObject({ startPage: 1, upperTs: null, lowerTs: null, markAs: "d" });
  });
  it("plans one segment per gap; a rest is 'd', a failure 'r'; no lower bound falls back to the cutoff", () => {
    const cutoff = d("2026-01-01T00:00:00Z");
    const plans = planGapRetries(
      [gap(), gap({ page: 0, attempts: 0, lowerTs: null, upperTs: null })],
      cutoff,
    );
    expect(plans[0]).toMatchObject({ isRest: false, segment: { startPage: 5, markAs: "r", isGapRetry: true } });
    expect(plans[0].segment.lowerTs).toEqual(d("2026-01-05T00:00:00Z"));
    expect(plans[1]).toMatchObject({ isRest: true, segment: { startPage: 1, markAs: "d", lowerTs: cutoff } });
  });
});

describe("nextCursor", () => {
  const newest = d("2026-02-01T00:00:00Z");
  it("moves to the newest item seen when nothing is missing", () => {
    expect(nextCursor([], newest)).toEqual(newest);
    expect(nextCursor([], null)).toBeNull();
  });
  it("never moves past an unfilled gap: stops at the lowest lower bound", () => {
    const cursor = nextCursor(
      [gap({ lowerTs: "2026-01-20T00:00:00Z" }), gap({ lowerTs: "2026-01-05T00:00:00Z" })],
      newest,
    );
    expect(cursor).toEqual(d("2026-01-05T00:00:00Z"));
  });
  it("stays put while a gap has no lower bound", () => {
    expect(nextCursor([gap(), gap({ lowerTs: null })], newest)).toBeNull();
  });
});

describe("finalStatus", () => {
  it.each([
    [{ cancelled: true, fatal: "x", gaps: 2, songsFetched: 5 }, "cancelled"],
    [{ cancelled: false, fatal: "x", gaps: 0, songsFetched: 5 }, "failed"],
    [{ cancelled: false, fatal: null, gaps: 1, songsFetched: 5 }, "completed_with_errors"],
    [{ cancelled: false, fatal: null, gaps: 1, songsFetched: 0 }, "failed"],
    [{ cancelled: false, fatal: null, gaps: 0, songsFetched: 0 }, "completed"],
  ] as const)("%j -> %s", (input, expected) => {
    expect(finalStatus({ ...input })).toBe(expected);
  });
});

describe("SegmentWalk", () => {
  it("walks until a page reaches the lower bound", () => {
    const walk = new SegmentWalk(seg({ lowerTs: d("2026-01-01T00:00:00Z") }), PAGE);
    expect(walk.pageLoaded({ newest: d("2026-03-01"), oldest: d("2026-02-01") })).toBe("proceed");
    expect(walk.pageSaved({ newest: d("2026-03-01"), oldest: d("2026-02-01"), total: 100, rawCount: 10 })).toEqual({ done: false });
    expect(walk.page).toBe(2);
    walk.pageLoaded({ newest: d("2026-01-30"), oldest: d("2025-12-31") });
    expect(walk.pageSaved({ newest: d("2026-01-30"), oldest: d("2025-12-31"), total: 100, rawCount: 10 }).done).toBe(true);
  });

  it("ends on the last page of the listing", () => {
    const walk = new SegmentWalk(seg(), PAGE);
    walk.page = 3;
    expect(walk.pageSaved({ newest: null, oldest: null, total: 25, rawCount: 5 }).done).toBe(true);
  });

  it("a page failing repeatedly becomes a gap bounded by its neighbours' timestamps", () => {
    const walk = new SegmentWalk(seg(), PAGE);
    walk.pageLoaded({ newest: d("2026-03-01T00:00:00Z"), oldest: d("2026-02-01T00:00:00Z") });
    walk.pageSaved({ newest: d("2026-03-01"), oldest: d("2026-02-01T00:00:00Z"), total: 100, rawCount: 10 });

    const failed = walk.pageFailed("503", 4, true);
    expect(failed.gap).toMatchObject({ page: 2, upperTs: "2026-02-01T00:00:00.000Z", lowerTs: null, attempts: 4 });
    expect(failed.outcome).toEqual({ kind: "next" });
    expect(walk.page).toBe(3);

    // The next page that loads supplies the gap's lower bound
    expect(walk.pageLoaded({ newest: d("2026-01-15T00:00:00Z"), oldest: d("2026-01-01T00:00:00Z") })).toBe("proceed");
    expect(failed.gap.lowerTs).toBe("2026-01-15T00:00:00.000Z");
  });

  it("gaps still open at the end reach down to the segment's bound", () => {
    const lower = d("2026-01-01T00:00:00Z");
    const walk = new SegmentWalk(seg({ lowerTs: lower }), PAGE);
    const { gap: g } = walk.pageFailed("x", 1, true);
    walk.close();
    expect(g.lowerTs).toBe(lower.toISOString());
  });

  it("circuit breaker: pause after 3 consecutive failures, stop and merge after the next 3", () => {
    const walk = new SegmentWalk(seg({ lowerTs: d("2026-01-01T00:00:00Z") }), PAGE);
    expect(walk.pageFailed("e1", 1, true).cooldown).toBe(false);
    expect(walk.pageFailed("e2", 2, true).cooldown).toBe(false);
    const third = walk.pageFailed("e3", 3, true);
    expect(third.cooldown).toBe(true);
    expect(third.outcome).toEqual({ kind: "next" });

    // After the pause a single failure trips the circuit a second time
    const fourth = walk.pageFailed("e4", 1, true);
    expect(fourth.outcome.kind).toBe("stop");
    if (fourth.outcome.kind !== "stop") return;
    expect(fourth.outcome.remove).toHaveLength(4);
    expect(fourth.outcome.add).toMatchObject({
      page: 1,
      lowerTs: "2026-01-01T00:00:00.000Z",
      attempts: 1 + 2 + 3 + 1,
      error: "Stopped after repeated failures: e4",
    });
  });

  it("a saved page resets the consecutive-failure count", () => {
    const walk = new SegmentWalk(seg(), PAGE);
    walk.pageFailed("a", 1, true);
    walk.pageFailed("b", 1, true);
    walk.pageLoaded({ newest: null, oldest: null });
    walk.pageSaved({ newest: null, oldest: null, total: 1000, rawCount: 10 });
    expect(walk.pageFailed("c", 1, true).cooldown).toBe(false);
    expect(walk.pageFailed("d", 1, true).cooldown).toBe(false);
  });

  it("a failure on the last known page ends the walk, but a saving failure does not", () => {
    const walk = new SegmentWalk(seg(), PAGE);
    walk.pageLoaded({ newest: null, oldest: null });
    walk.pageSaved({ newest: null, oldest: null, total: 20, rawCount: 10 });
    expect(walk.page).toBe(2);
    expect(walk.pageFailed("save", 1, false).outcome).toEqual({ kind: "next" });
    walk.page = 2;
    expect(walk.pageFailed("fetch", 1, true).outcome).toEqual({ kind: "end" });
  });

  it("the unfetched rest is a pending gap at the current page", () => {
    const walk = new SegmentWalk(seg({ upperTs: d("2026-02-01T00:00:00Z"), lowerTs: d("2026-01-01T00:00:00Z") }), PAGE);
    expect(walk.rest()).toEqual({
      page: 1,
      upperTs: "2026-02-01T00:00:00.000Z",
      lowerTs: "2026-01-01T00:00:00.000Z",
      attempts: 0,
      error: "Not fetched yet",
      pending: true,
    });
  });

  it("shifting listing: shrinking total steps back, bounded by MAX_STEP_BACKS and the segment start", () => {
    const walk = new SegmentWalk(seg({ startPage: 4 }), PAGE);
    walk.pageLoaded({ newest: null, oldest: null });
    walk.pageSaved({ newest: null, oldest: null, total: 1000, rawCount: 10 });
    expect(walk.page).toBe(5);
    // 25 entries deleted above: back by ceil(25/10)=3 pages, but not before startPage
    const r = walk.pageSaved({ newest: null, oldest: null, total: 975, rawCount: 10 });
    expect(r).toEqual({ done: false, shrankBy: 25 });
    expect(walk.page).toBe(4);
    // Three step-backs at most
    for (let total = 974; total > 971; total--) walk.pageSaved({ newest: null, oldest: null, total, rawCount: 10 });
    const before = walk.page;
    expect(walk.pageSaved({ newest: null, oldest: null, total: 900, rawCount: 10 }).shrankBy).toBeUndefined();
    expect(walk.page).toBe(before + 1);
  });

  it("gap retry steps back until a page reaches the item before the gap", () => {
    const walk = new SegmentWalk(
      seg({ startPage: 5, isGapRetry: true, upperTs: d("2026-02-01T00:00:00Z") }),
      PAGE,
    );
    // Page 5 starts below the item before the gap: entries above were deleted, go back
    expect(walk.pageLoaded({ newest: d("2026-01-20T00:00:00Z"), oldest: d("2026-01-10T00:00:00Z") })).toBe("step_back");
    expect(walk.page).toBe(4);
    expect(walk.pageLoaded({ newest: d("2026-02-05T00:00:00Z"), oldest: d("2026-01-25T00:00:00Z") })).toBe("proceed");
    // Only the first page of a segment steps back
    expect(walk.pageLoaded({ newest: d("2026-01-01T00:00:00Z"), oldest: d("2025-12-01T00:00:00Z") })).toBe("proceed");
  });

  it("gap retry gives up stepping back after 3 tries and never goes below page 1", () => {
    const walk = new SegmentWalk(
      seg({ startPage: 9, isGapRetry: true, upperTs: d("2026-02-01T00:00:00Z") }),
      PAGE,
    );
    const old = { newest: d("2025-01-01T00:00:00Z"), oldest: d("2024-12-01T00:00:00Z") };
    expect(walk.pageLoaded(old)).toBe("step_back");
    expect(walk.pageLoaded(old)).toBe("step_back");
    expect(walk.pageLoaded(old)).toBe("step_back");
    expect(walk.page).toBe(6);
    expect(walk.pageLoaded(old)).toBe("proceed");
  });
});
