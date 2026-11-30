/**
 * Pure planning for a provider fetch: which stretches of the listing to walk,
 * how a walk reacts to failures and shifting pages, and where the cursor may go.
 * No Redis, no database, no clock: the runner does the I/O and asks this module
 * what to do next.
 */
import type { FetchGap, FetchPageState, FetchRunMode, FetchRunStatus } from "@/types";

/** The next incremental fetch re-reads this much below the cursor (clock skew, late indexing) */
export const CURSOR_OVERLAP_MS = 24 * 60 * 60 * 1000;
/** Consecutive failed pages before pausing; a second trip ends the pass */
export const CIRCUIT_FAILURES = 3;
export const MAX_STEP_BACKS = 3;

export interface Segment {
  startPage: number;
  /** sourceUpdatedAt of the last item before startPage (null = top of the list) */
  upperTs: Date | null;
  /** The walk ends once an item at/below this is reached (null = whole listing) */
  lowerTs: Date | null;
  isGapRetry: boolean;
  /** How fetched pages show on the page map ("r" = recovered after a failure) */
  markAs: FetchPageState;
}

const iso = (date: Date | null | undefined) => (date ? date.toISOString() : null);
const toDate = (value: string | null | undefined) => (value ? new Date(value) : null);

/** Where an incremental run stops: 24h below the cursor. A full run (or no cursor) reads everything. */
export function planCutoff(mode: FetchRunMode, cursor: Date | null): Date | null {
  return mode === "incremental" && cursor ? new Date(cursor.getTime() - CURSOR_OVERLAP_MS) : null;
}

export function mainSegment(cutoff: Date | null): Segment {
  return { startPage: 1, upperTs: null, lowerTs: cutoff, isGapRetry: false, markAs: "d" };
}

export interface GapPlan {
  gap: FetchGap;
  /** attempts === 0: the unfetched rest of a stopped/interrupted pass, not a failure */
  isRest: boolean;
  segment: Segment;
}

/** One segment per gap, in order; a gap with no lower bound reads down to the run's cutoff */
export function planGapRetries(gaps: FetchGap[], cutoff: Date | null): GapPlan[] {
  return gaps.map((gap) => {
    const isRest = gap.attempts === 0;
    return {
      gap,
      isRest,
      segment: {
        startPage: Math.max(1, gap.page),
        upperTs: toDate(gap.upperTs),
        lowerTs: toDate(gap.lowerTs) ?? cutoff,
        isGapRetry: true,
        markAs: isRest ? "d" : "r",
      },
    };
  });
}

/**
 * Everything newer than the cursor gets re-read by the next incremental fetch.
 * With gaps left, the cursor may only move up to the lowest gap's lower bound,
 * and not at all while a gap has no lower bound. null = leave the cursor alone.
 */
export function nextCursor(gaps: FetchGap[], newestSeenAt: Date | null): Date | null {
  if (gaps.length === 0) return newestSeenAt;
  if (gaps.some((g) => !g.lowerTs)) return null;
  return gaps.map((g) => new Date(g.lowerTs!)).reduce((min, d) => (d < min ? d : min));
}

export function finalStatus(input: {
  cancelled: boolean;
  fatal: string | null;
  gaps: number;
  songsFetched: number;
}): FetchRunStatus {
  if (input.cancelled) return "cancelled";
  if (input.fatal) return "failed";
  if (input.gaps > 0) return input.songsFetched > 0 ? "completed_with_errors" : "failed";
  return "completed";
}

export interface PageRange {
  newest: Date | null;
  oldest: Date | null;
}

export type FailureOutcome =
  | { kind: "next" } // `page` already points at the next page
  | { kind: "end" } // the failed page was the last one of the listing
  | { kind: "stop"; remove: FetchGap[]; add: FetchGap }; // circuit tripped twice

export interface FailureDecision {
  /** The new gap for the failed page (its lowerTs is filled in by later pages) */
  gap: FetchGap;
  /** The circuit tripped for the first time: pause before the next page */
  cooldown: boolean;
  outcome: FailureOutcome;
}

/**
 * State machine for walking pages from seg.startPage until an item at/below
 * seg.lowerTs is reached or the listing ends. Failed pages become gaps; the walk
 * continues. The caller fetches/saves and reports each result.
 */
export class SegmentWalk {
  page: number;
  private lastTs: Date | null; // oldest dated item before `page`
  private lastTotal: number | null = null;
  private openGaps: FetchGap[] = []; // failed pages still waiting for their lower bound
  private consecutiveFailures = 0;
  private circuitTrips = 0;
  private stepBacks = 0;
  private firstPage = true;
  private lastError = "";

  constructor(
    private readonly seg: Segment,
    private readonly pageSize: number,
  ) {
    this.page = seg.startPage;
    this.lastTs = seg.upperTs;
  }

  /** The not-yet-fetched rest of this walk, persisted so a stop/crash leaves a resumable run */
  rest(): FetchGap {
    return {
      page: this.page,
      upperTs: iso(this.lastTs),
      lowerTs: iso(this.seg.lowerTs),
      attempts: 0,
      error: "Not fetched yet",
      pending: true,
    };
  }

  /**
   * The current page failed (after its retries, or saving it failed).
   * `listEndKnown`: a fetch failure on the last known page ends the walk; a
   * saving failure never does.
   */
  pageFailed(error: string, attempts: number, listEndKnown: boolean): FailureDecision {
    this.consecutiveFailures++;
    this.lastError = error;
    const gap: FetchGap = {
      page: this.page,
      upperTs: iso(this.lastTs),
      lowerTs: null,
      attempts,
      error,
    };
    this.openGaps.push(gap);

    let cooldown = false;
    if (this.consecutiveFailures >= CIRCUIT_FAILURES) {
      this.circuitTrips++;
      if (this.circuitTrips > 1) {
        return { gap, cooldown: false, outcome: this.closeAfterCircuit() };
      }
      cooldown = true;
      // After the pause one more failure trips the circuit again
      this.consecutiveFailures = CIRCUIT_FAILURES - 1;
    }

    if (listEndKnown && this.lastTotal !== null) {
      const lastPage = Math.ceil(this.lastTotal / this.pageSize);
      if (this.page >= lastPage) return { gap, cooldown, outcome: { kind: "end" } };
    }
    this.page++;
    return { gap, cooldown, outcome: { kind: "next" } };
  }

  /**
   * A page came back (before it is saved). "step_back": the walk moved to the
   * previous page, fetch that one instead. "proceed": save this page.
   *
   * Gap retry: start at or above the gap and step back until a page reaches the
   * item just before the gap (normally one page of overlap; more if entries above
   * were deleted and the gap slid onto earlier pages).
   */
  pageLoaded(range: PageRange): "step_back" | "proceed" {
    const { newest } = range;
    if (
      this.seg.isGapRetry &&
      this.firstPage &&
      this.page > 1 &&
      this.seg.upperTs &&
      newest &&
      newest < this.seg.upperTs &&
      this.stepBacks < MAX_STEP_BACKS
    ) {
      this.stepBacks++;
      this.page--;
      return "step_back";
    }
    this.firstPage = false;
    if (newest) {
      for (const gap of this.openGaps) gap.lowerTs = newest.toISOString();
      this.openGaps = [];
    }
    return "proceed";
  }

  /** The page was saved. Decides whether the walk goes on, and from which page. */
  pageSaved(info: PageRange & { total: number | null; rawCount: number }): {
    done: boolean;
    /** The listing shrank by this many entries and the walk moved back */
    shrankBy?: number;
  } {
    const { oldest, total, rawCount } = info;
    this.consecutiveFailures = 0;
    if (oldest) this.lastTs = oldest;

    // The listing shrank (entries deleted above us): everything moved up, so
    // step back to avoid skipping the entries that slid onto earlier pages
    if (
      total !== null &&
      this.lastTotal !== null &&
      total < this.lastTotal &&
      this.stepBacks < MAX_STEP_BACKS
    ) {
      const back = Math.ceil((this.lastTotal - total) / this.pageSize);
      const shrankBy = this.lastTotal - total;
      this.stepBacks++;
      this.lastTotal = total;
      this.page = Math.max(this.seg.startPage, this.page - back);
      return { done: false, shrankBy };
    }
    if (total !== null) this.lastTotal = total;

    const reachedLower = !!(this.seg.lowerTs && oldest && oldest <= this.seg.lowerTs);
    const lastPage =
      rawCount === 0 ||
      (total !== null && this.page >= Math.ceil(total / this.pageSize)) ||
      (total === null && rawCount < this.pageSize);
    if (reachedLower || lastPage) return { done: true };
    this.page++;
    return { done: false };
  }

  /** The walk ended normally: failed pages at the very end reach down to the segment's bound */
  close() {
    for (const gap of this.openGaps) gap.lowerTs = iso(this.seg.lowerTs);
    this.openGaps = [];
  }

  /** Repeated failures: stop this pass and keep the whole unfetched stretch as one gap */
  private closeAfterCircuit(): FailureOutcome {
    const open = this.openGaps;
    this.openGaps = [];
    return {
      kind: "stop",
      remove: open,
      add: {
        page: open[0].page,
        upperTs: open[0].upperTs,
        lowerTs: iso(this.seg.lowerTs),
        attempts: open.reduce((sum, g) => sum + g.attempts, 0),
        error: `Stopped after repeated failures: ${this.lastError}`,
      },
    };
  }
}
