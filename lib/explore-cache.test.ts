import { describe, expect, it, vi } from "vitest";
import {
  createExploreCache,
  EXPLORE_GEN_KEY,
  exploreDataKey,
  songsChanged,
  type ExploreCacheStore,
} from "./explore-cache";

function memoryStore() {
  const map = new Map<string, string>();
  const store: ExploreCacheStore = {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    del: async (k) => void map.delete(k),
    incr: async (k) => {
      const n = (Number(map.get(k)) || 0) + 1;
      map.set(k, String(n));
      return n;
    },
  };
  return { map, store };
}

const brokenStore: ExploreCacheStore = {
  get: () => Promise.reject(new Error("down")),
  set: () => Promise.reject(new Error("down")),
  del: () => Promise.reject(new Error("down")),
  incr: () => Promise.reject(new Error("down")),
};

const silent = () => {};

describe("songsChanged", () => {
  it("is true only when songs were added or updated", () => {
    expect(songsChanged({ added: 0, updated: 0 })).toBe(false);
    expect(songsChanged({ added: null, updated: undefined })).toBe(false);
    expect(songsChanged({})).toBe(false);
    expect(songsChanged({ added: 1, updated: 0 })).toBe(true);
    expect(songsChanged({ added: 0, updated: 3 })).toBe(true);
  });
});

describe("createExploreCache", () => {
  it("computes once and then serves from the store, with no expiry", async () => {
    const { map, store } = memoryStore();
    const compute = vi.fn(async () => ({ n: 1 }));
    const cache = createExploreCache({ store, compute, warn: silent });

    expect(await cache.get()).toEqual({ n: 1 });
    expect(await cache.get()).toEqual({ n: 1 });
    expect(compute).toHaveBeenCalledTimes(1);
    expect(map.get(exploreDataKey(0))).toBe(JSON.stringify({ n: 1 }));
  });

  it("shares one computation between concurrent misses", async () => {
    const { store } = memoryStore();
    const compute = vi.fn(async () => ({ n: 1 }));
    const cache = createExploreCache({ store, compute, warn: silent });

    await Promise.all([cache.get(), cache.get(), cache.get()]);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("recomputes after an invalidation and drops the old entry", async () => {
    const { map, store } = memoryStore();
    let n = 0;
    const compute = vi.fn(async () => ({ n: ++n }));
    const cache = createExploreCache({ store, compute, warn: silent });

    await cache.get();
    await cache.invalidate();
    expect(map.has(exploreDataKey(0))).toBe(false);
    expect(map.get(EXPLORE_GEN_KEY)).toBe("1");
    expect(compute).toHaveBeenCalledTimes(1); // no warm-up asked

    expect(await cache.get()).toEqual({ n: 2 });
    expect(map.get(exploreDataKey(1))).toBe(JSON.stringify({ n: 2 }));
  });

  it("warms the cache right away when asked", async () => {
    const { map, store } = memoryStore();
    let n = 0;
    const cache = createExploreCache({ store, compute: async () => ({ n: ++n }), warn: silent });

    await cache.get();
    await cache.invalidate({ warm: true });
    expect(map.get(exploreDataKey(1))).toBe(JSON.stringify({ n: 2 }));
  });

  it("does not write back a result computed before an invalidation", async () => {
    const { map, store } = memoryStore();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let n = 0;
    const compute = vi.fn(async () => {
      const value = ++n;
      if (value === 1) await gate;
      return { n: value };
    });
    const cache = createExploreCache({ store, compute, warn: silent });

    const stale = cache.get(); // starts computing at generation 0
    await vi.waitFor(() => expect(compute).toHaveBeenCalledTimes(1));
    await cache.invalidate(); // songs written meanwhile
    release();
    expect(await stale).toEqual({ n: 1 });
    expect(map.has(exploreDataKey(0))).toBe(false);
    expect(map.has(exploreDataKey(1))).toBe(false);

    expect(await cache.get()).toEqual({ n: 2 });
  });

  it("still serves data when the store is down, and invalidate never throws", async () => {
    const warn = vi.fn();
    const compute = vi.fn(async () => ({ n: 1 }));
    const cache = createExploreCache({ store: brokenStore, compute, warn });

    expect(await cache.get()).toEqual({ n: 1 });
    await expect(cache.invalidate({ warm: true })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it("invalidate does not throw when the warm-up computation fails", async () => {
    const { store } = memoryStore();
    const warn = vi.fn();
    const cache = createExploreCache({
      store,
      compute: () => Promise.reject(new Error("db down")),
      warn,
    });

    await expect(cache.invalidate({ warm: true })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith("explore cache warm-up failed:", expect.any(Error));
  });
});
