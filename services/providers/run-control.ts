/**
 * Provider run control: the one place that knows how a fetch run is started,
 * stopped, owned and observed.
 *
 * Protocol (Redis key names are part of the contract with runs in flight across a deploy):
 * - `provider:{source}:running`  lock; holds the run id (a short-lived placeholder
 *   between "acquired" and "run created"); TTL refreshed by the runner.
 * - `provider:{source}:cancel`   stop request, polled by the runner between requests.
 * - `provider:{source}:progress` latest snapshot; `provider:events` channel carries updates.
 * - `provider:{source}:pace`     the learned request pace.
 *
 * Only the lock owner may release the lock (atomic compare-and-delete in the store).
 * This file has no Redis or database imports: those live behind `RunControlStore`
 * and `RunRepo` so tests can use the in-memory versions.
 */
import type {
  FetchRunMode,
  FetchRunSnapshot,
  ProviderEvent,
  ProviderSource,
  ProviderStatus,
} from "@/types";

export const LOCK_TTL_SECONDS = 120;
export const CANCEL_TTL_SECONDS = 15 * 60;
export const SNAPSHOT_TTL_SECONDS = 7 * 24 * 60 * 60;
export const PACE_TTL_SECONDS = 30 * 24 * 60 * 60;
/** Lock value between "lock acquired" and "run row created" in start() */
export const LOCK_PLACEHOLDER = "queued";

export type RunAction = "fetch" | "retry_gaps";

export interface FetchJobData {
  runId: string;
  source: ProviderSource;
  action: RunAction;
}

/** Storage seam: Redis in production, memory in tests. Key naming belongs to the adapter. */
export interface RunControlStore {
  /** SET NX EX: true when `owner` now holds the lock */
  acquireLock(source: ProviderSource, owner: string, ttlSeconds: number): Promise<boolean>;
  /** Unconditional SET EX (the runner taking over its own run, and refreshing) */
  setLock(source: ProviderSource, owner: string, ttlSeconds: number): Promise<void>;
  /** Atomically replace the lock value `from` with `to`; false when the lock is not `from` */
  swapLock(source: ProviderSource, from: string, to: string, ttlSeconds: number): Promise<boolean>;
  lockOwner(source: ProviderSource): Promise<string | null>;
  /** Atomic compare-and-delete: only deletes when the lock value is `owner` */
  releaseLock(source: ProviderSource, owner: string): Promise<boolean>;

  setCancel(source: ProviderSource, ttlSeconds: number): Promise<void>;
  clearCancel(source: ProviderSource): Promise<void>;
  isCancelRequested(source: ProviderSource): Promise<boolean>;

  getSnapshot(source: ProviderSource): Promise<FetchRunSnapshot | null>;
  /** Save as the latest snapshot (TTL only when given) and publish the event */
  putSnapshot(snapshot: FetchRunSnapshot, ttlSeconds?: number): Promise<void>;

  getPace(source: ProviderSource): Promise<number | null>;
  setPace(source: ProviderSource, ms: number, ttlSeconds: number): Promise<void>;

  subscribe(listener: (event: ProviderEvent) => void): Promise<() => void>;
}

/** The database side of "what is the latest run" and "create a run" */
export interface RunRepo {
  hasActiveRun(source: ProviderSource): Promise<boolean>;
  latest(source: ProviderSource): Promise<RunRow | null>;
  /** Insert a new queued run (and make sure the provider row exists) */
  create(source: ProviderSource, mode: FetchRunMode): Promise<RunRow>;
  markQueueFailed(runId: string): Promise<void>;
}

/** The run fields run control needs; the Drizzle row satisfies it */
export interface RunRow {
  id: string;
  status: string;
  gaps: { pending?: boolean }[];
  snapshot: FetchRunSnapshot;
}

export type StartResult =
  | { ok: true; runId: string; snapshot: FetchRunSnapshot }
  | { ok: false; reason: "already_running" | "nothing_to_retry" };

export type StopResult = { ok: true } | { ok: false; reason: "not_running" };

const RESUMABLE = ["completed_with_errors", "failed", "cancelled", "interrupted"];

export interface RunControlDeps {
  store: RunControlStore;
  repo: RunRepo;
}

/** What the runner holds while it executes a run */
export interface RunSession {
  readonly runId: string;
  /** Keep the lock alive (call regularly) */
  refreshLock(): Promise<void>;
  /** True once a stop was requested */
  isCancelled(): Promise<boolean>;
  publish(snapshot: FetchRunSnapshot, final?: boolean): Promise<void>;
  loadPace(): Promise<number | null>;
  /** End of the run: remember the pace, clear the stop request, release the lock if still ours */
  finish(paceMs?: number): Promise<void>;
}

export class RunControl {
  constructor(private readonly deps: RunControlDeps) {}

  /**
   * Start a run (a new fetch, or a retry of the latest run's gaps) and hand it to `enqueue`.
   * Refused while another run of the source is queued or running.
   */
  async start(
    source: ProviderSource,
    action: RunAction,
    mode: FetchRunMode,
    enqueue: (job: FetchJobData) => Promise<unknown>,
  ): Promise<StartResult> {
    const { store, repo } = this.deps;
    if (await repo.hasActiveRun(source)) return { ok: false, reason: "already_running" };
    if (!(await store.acquireLock(source, LOCK_PLACEHOLDER, LOCK_TTL_SECONDS))) {
      return { ok: false, reason: "already_running" };
    }
    let lockHolder = LOCK_PLACEHOLDER;
    let createdRunId: string | null = null;
    try {
      // A stale stop request must not cancel this new run
      await store.clearCancel(source);

      let runId: string;
      let snapshot: FetchRunSnapshot;
      if (action === "retry_gaps") {
        const latest = await repo.latest(source);
        if (
          !latest ||
          !RESUMABLE.includes(latest.status) ||
          latest.gaps.length === 0
        ) {
          await store.releaseLock(source, lockHolder);
          return { ok: false, reason: "nothing_to_retry" };
        }
        runId = latest.id;
        snapshot = { ...latest.snapshot, status: "queued", phase: "queued" };
      } else {
        const run = await repo.create(source, mode);
        runId = createdRunId = run.id;
        snapshot = run.snapshot;
      }

      // The lock now names the run, so only that run (or its failed job) can release it
      if (await store.swapLock(source, LOCK_PLACEHOLDER, runId, LOCK_TTL_SECONDS)) {
        lockHolder = runId;
      }
      await enqueue({ runId, source, action });
      await store.putSnapshot(snapshot, SNAPSHOT_TTL_SECONDS);
      return { ok: true, runId, snapshot };
    } catch (error) {
      await store.releaseLock(source, lockHolder).catch(() => undefined);
      // Never leave a "queued" run behind: it would block every later fetch
      if (createdRunId) await repo.markQueueFailed(createdRunId).catch(() => undefined);
      throw error;
    }
  }

  /** Ask the running (or queued) fetch to stop; it stops between requests */
  async stop(source: ProviderSource): Promise<StopResult> {
    if (!(await this.deps.store.lockOwner(source))) return { ok: false, reason: "not_running" };
    await this.deps.store.setCancel(source, CANCEL_TTL_SECONDS);
    return { ok: true };
  }

  /** Is a run active, and what is its latest state (live snapshot, else the latest run in the DB) */
  async status(source: ProviderSource): Promise<Pick<ProviderStatus, "isRunning" | "run">> {
    const { store, repo } = this.deps;
    const isRunning = (await store.lockOwner(source)) !== null;
    let run = await store.getSnapshot(source);
    if (!run) run = (await repo.latest(source))?.snapshot ?? null;
    return { isRunning, run };
  }

  subscribe(listener: (event: ProviderEvent) => void): Promise<() => void> {
    return this.deps.store.subscribe(listener);
  }

  /** Publish a snapshot that no runner is producing (queued, or recovered after a restart) */
  publish(snapshot: FetchRunSnapshot): Promise<void> {
    return this.deps.store.putSnapshot(snapshot, SNAPSHOT_TTL_SECONDS);
  }

  /**
   * The runner takes over the lock for its run. Taking over is unconditional: the
   * queue already decided this job runs now (a lock left by an older release says "queued").
   */
  async attach(source: ProviderSource, runId: string): Promise<RunSession> {
    const { store } = this.deps;
    await store.setLock(source, runId, LOCK_TTL_SECONDS);
    return {
      runId,
      refreshLock: () => store.setLock(source, runId, LOCK_TTL_SECONDS),
      isCancelled: () => store.isCancelRequested(source),
      publish: (snapshot, final = false) =>
        store.putSnapshot(snapshot, final ? SNAPSHOT_TTL_SECONDS : undefined),
      loadPace: () => store.getPace(source),
      finish: async (paceMs) => {
        if (paceMs !== undefined) await store.setPace(source, paceMs, PACE_TTL_SECONDS);
        await store.clearCancel(source);
        await store.releaseLock(source, runId);
      },
    };
  }

  /** A job failed: free the lock, but only when that job's run still owns it */
  async releaseIfOwner(source: ProviderSource, runId: string): Promise<boolean> {
    return this.deps.store.releaseLock(source, runId);
  }
}

export function createRunControl(deps: RunControlDeps): RunControl {
  return new RunControl(deps);
}
