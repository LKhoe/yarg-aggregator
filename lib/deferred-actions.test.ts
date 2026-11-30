import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDeferredActions } from "./deferred-actions";

describe("createDeferredActions", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs after the delay", () => {
    const d = createDeferredActions();
    const run = vi.fn();
    d.schedule("a", run, 1000);
    vi.advanceTimersByTime(999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledWith({ keepalive: false });
    expect(d.has("a")).toBe(false);
  });

  it("does not run when cancelled, and cancel reports whether it was pending", () => {
    const d = createDeferredActions();
    const run = vi.fn();
    d.schedule("a", run, 1000);
    expect(d.cancel("a")).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(run).not.toHaveBeenCalled();
    expect(d.cancel("a")).toBe(false);
  });

  it("cancel returns false once the action already ran", () => {
    const d = createDeferredActions();
    d.schedule("a", vi.fn(), 10);
    vi.advanceTimersByTime(10);
    expect(d.cancel("a")).toBe(false);
  });

  it("flushAll runs every pending action once, with keepalive", () => {
    const d = createDeferredActions();
    const a = vi.fn();
    const b = vi.fn();
    d.schedule("a", a, 1000);
    d.schedule("b", b, 1000);
    d.flushAll();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledWith({ keepalive: true });
    vi.advanceTimersByTime(5000);
    expect(a).toHaveBeenCalledTimes(1);
  });

  it("rescheduling a key flushes the previous action", () => {
    const d = createDeferredActions();
    const a = vi.fn();
    const b = vi.fn();
    d.schedule("k", a, 1000);
    d.schedule("k", b, 1000);
    expect(a).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(b).toHaveBeenCalledTimes(1);
  });
});
