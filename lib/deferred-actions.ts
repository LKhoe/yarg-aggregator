/**
 * Runs actions after a delay unless cancelled, and can run every pending one
 * immediately (page unmount / tab close). Used for "remove, with Undo": the
 * request is only sent once the undo window has passed.
 */
export type DeferredRun = (opts: { keepalive: boolean }) => void;

export function createDeferredActions() {
  const pending = new Map<string, { run: DeferredRun; timer: ReturnType<typeof setTimeout> }>();

  function finish(key: string, keepalive: boolean) {
    const entry = pending.get(key);
    if (!entry) return false;
    clearTimeout(entry.timer);
    pending.delete(key);
    entry.run({ keepalive });
    return true;
  }

  return {
    /** Schedule `run` after `delayMs`. Scheduling an existing key flushes the old action first. */
    schedule(key: string, run: DeferredRun, delayMs: number) {
      finish(key, false);
      pending.set(key, { run, timer: setTimeout(() => finish(key, false), delayMs) });
    },
    /** Cancel without running. Returns false if it already ran (or never existed). */
    cancel(key: string): boolean {
      const entry = pending.get(key);
      if (!entry) return false;
      clearTimeout(entry.timer);
      pending.delete(key);
      return true;
    },
    /** Run everything still pending now. `keepalive` is for requests that must outlive the page. */
    flushAll(keepalive = true) {
      for (const key of [...pending.keys()]) finish(key, keepalive);
    },
    has: (key: string) => pending.has(key),
  };
}
