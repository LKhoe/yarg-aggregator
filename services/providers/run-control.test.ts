import { describe, expect, it, vi } from "vitest";
import type { FetchRunSnapshot, ProviderEvent } from "@/types";
import { PROVIDER_SOURCES } from "@/types";
import { sourceEnum } from "@/lib/db/schema";
import {
  LOCK_PLACEHOLDER,
  createRunControl,
  type RunRepo,
  type RunRow,
} from "./run-control";
import { createMemoryStore } from "./run-control-memory";

const snap = (runId: string, status: FetchRunSnapshot["status"] = "queued"): FetchRunSnapshot =>
  ({ runId, source: "enchor", mode: "incremental", status, phase: "queued", gaps: [] }) as unknown as FetchRunSnapshot;

function setup(initial: RunRow[] = []) {
  const runs = [...initial];
  let n = 0;
  const repo: RunRepo = {
    async hasActiveRun() {
      return runs.some((r) => ["queued", "running"].includes(r.status));
    },
    async latest() {
      return runs[runs.length - 1] ?? null;
    },
    async create() {
      const id = `run-${++n}`;
      const row: RunRow = { id, status: "queued", gaps: [], snapshot: snap(id) };
      runs.push(row);
      return row;
    },
    async markQueueFailed(runId) {
      const row = runs.find((r) => r.id === runId);
      if (row) row.status = "failed";
    },
  };
  const mem = createMemoryStore();
  const control = createRunControl({ store: mem.store, repo });
  const enqueue = vi.fn(async () => undefined);
  return { control, mem, runs, enqueue };
}

describe("start", () => {
  it("creates a run, hands the lock to the run id and enqueues the job", async () => {
    const { control, mem, enqueue } = setup();
    const result = await control.start("enchor", "fetch", "incremental", enqueue);
    expect(result).toMatchObject({ ok: true, runId: "run-1" });
    expect(mem.locks.get("enchor")).toBe("run-1");
    expect(enqueue).toHaveBeenCalledWith({ runId: "run-1", source: "enchor", action: "fetch" });
    expect(mem.snapshots.get("enchor")?.runId).toBe("run-1");
  });

  it("refuses a double start", async () => {
    const { control, enqueue } = setup();
    await control.start("enchor", "fetch", "incremental", enqueue);
    const second = await control.start("enchor", "fetch", "full", enqueue);
    expect(second).toEqual({ ok: false, reason: "already_running" });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it("refuses when the lock is held even if no run is active in the DB", async () => {
    const { control, mem, enqueue } = setup();
    mem.locks.set("enchor", "someone");
    expect(await control.start("enchor", "fetch", "incremental", enqueue)).toEqual({
      ok: false,
      reason: "already_running",
    });
    expect(mem.locks.get("enchor")).toBe("someone");
  });

  it("clears a stale stop request", async () => {
    const { control, mem, enqueue } = setup();
    mem.cancels.add("enchor");
    await control.start("enchor", "fetch", "incremental", enqueue);
    expect(mem.cancels.has("enchor")).toBe(false);
  });

  it("retry_gaps with nothing to retry releases the lock", async () => {
    const { control, mem, enqueue } = setup([
      { id: "old", status: "completed", gaps: [], snapshot: snap("old", "completed") },
    ]);
    expect(await control.start("enchor", "retry_gaps", "incremental", enqueue)).toEqual({
      ok: false,
      reason: "nothing_to_retry",
    });
    expect(mem.locks.has("enchor")).toBe(false);
  });

  it("retry_gaps reuses the latest run", async () => {
    const { control, mem, enqueue } = setup([
      { id: "old", status: "failed", gaps: [{}], snapshot: snap("old", "failed") },
    ]);
    const result = await control.start("enchor", "retry_gaps", "incremental", enqueue);
    expect(result).toMatchObject({ ok: true, runId: "old" });
    expect(mem.locks.get("enchor")).toBe("old");
    expect(enqueue).toHaveBeenCalledWith({ runId: "old", source: "enchor", action: "retry_gaps" });
  });

  it("an enqueue failure frees the lock and fails the queued run", async () => {
    const { control, mem, runs } = setup();
    await expect(
      control.start("enchor", "fetch", "incremental", async () => {
        throw new Error("redis down");
      }),
    ).rejects.toThrow("redis down");
    expect(mem.locks.has("enchor")).toBe(false);
    expect(runs[0].status).toBe("failed");
  });

  it("does not free a lock that another run took meanwhile", async () => {
    const { control, mem } = setup();
    await expect(
      control.start("enchor", "fetch", "incremental", async () => {
        mem.locks.set("enchor", "other-run");
        throw new Error("boom");
      }),
    ).rejects.toThrow();
    expect(mem.locks.get("enchor")).toBe("other-run");
  });
});

describe("stop", () => {
  it("sets the cancel flag while a run holds the lock", async () => {
    const { control, mem, enqueue } = setup();
    await control.start("enchor", "fetch", "incremental", enqueue);
    expect(await control.stop("enchor")).toEqual({ ok: true });
    expect(mem.cancels.has("enchor")).toBe(true);
  });

  it("refuses when nothing runs", async () => {
    const { control, mem } = setup();
    expect(await control.stop("enchor")).toEqual({ ok: false, reason: "not_running" });
    expect(mem.cancels.size).toBe(0);
  });
});

describe("ownership", () => {
  it("the runner sees the stop request, and finish clears it and releases its lock", async () => {
    const { control, mem } = setup();
    mem.locks.set("enchor", LOCK_PLACEHOLDER);
    const session = await control.attach("enchor", "run-1");
    expect(mem.locks.get("enchor")).toBe("run-1");
    expect(await session.isCancelled()).toBe(false);
    await control.stop("enchor");
    expect(await session.isCancelled()).toBe(true);
    await session.finish(1500);
    expect(mem.locks.has("enchor")).toBe(false);
    expect(mem.cancels.has("enchor")).toBe(false);
    expect(mem.paces.get("enchor")).toBe(1500);
  });

  it("finish by a run that lost the lock leaves the new owner's lock alone", async () => {
    const { control, mem } = setup();
    const session = await control.attach("enchor", "run-1");
    mem.locks.set("enchor", "run-2");
    await session.finish();
    expect(mem.locks.get("enchor")).toBe("run-2");
  });

  it("releaseIfOwner (failed job cleanup) only frees the owner's lock", async () => {
    const { control, mem } = setup();
    mem.locks.set("enchor", "run-2");
    expect(await control.releaseIfOwner("enchor", "run-1")).toBe(false);
    expect(mem.locks.get("enchor")).toBe("run-2");
    expect(await control.releaseIfOwner("enchor", "run-2")).toBe(true);
    expect(mem.locks.has("enchor")).toBe(false);
    expect(await control.releaseIfOwner("enchor", "run-2")).toBe(false);
  });
});

describe("status and events", () => {
  it("falls back to the latest run when Redis has no snapshot", async () => {
    const { control } = setup([{ id: "old", status: "completed", gaps: [], snapshot: snap("old", "completed") }]);
    const status = await control.status("enchor");
    expect(status.isRunning).toBe(false);
    expect(status.run?.runId).toBe("old");
  });

  it("prefers the live snapshot and reports the lock", async () => {
    const { control, mem } = setup([{ id: "old", status: "completed", gaps: [], snapshot: snap("old") }]);
    mem.locks.set("enchor", "live");
    await mem.store.putSnapshot(snap("live", "running"));
    expect(await control.status("enchor")).toMatchObject({ isRunning: true, run: { runId: "live" } });
  });

  it("subscribers get typed snapshot events until they unsubscribe", async () => {
    const { control, enqueue } = setup();
    const seen: ProviderEvent[] = [];
    const unsubscribe = await control.subscribe((e) => seen.push(e));
    await control.start("enchor", "fetch", "incremental", enqueue);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ type: "snapshot", source: "enchor", run: { runId: "run-1" } });
    unsubscribe();
    await control.publish(snap("run-1"));
    expect(seen).toHaveLength(1);
  });
});

describe("sources", () => {
  it("the client list matches the schema enum", () => {
    expect([...PROVIDER_SOURCES].sort()).toEqual([...sourceEnum.enumValues].sort());
  });
});
