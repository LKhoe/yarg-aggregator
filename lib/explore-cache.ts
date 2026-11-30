// Cache of the /explore shelves. The shelves only change when songs are written (a provider
// fetch run or an installed-songs upload), so the cache never expires: writers call
// `invalidate()` instead. A generation counter keeps a computation that started before an
// invalidation from writing its stale result back.
//
// No database or Redis import here: the store and the computation are injected (tests use fakes).

export interface ExploreCacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
  del(key: string): Promise<unknown>;
  incr(key: string): Promise<number>;
}

export const EXPLORE_GEN_KEY = "explore:gen";
export const exploreDataKey = (gen: number) => `explore:data:${gen}`;

/** True when a write added or updated songs (counters of a fetch run or an upload). */
export function songsChanged(counts: { added?: number | null; updated?: number | null }): boolean {
  return (counts.added ?? 0) > 0 || (counts.updated ?? 0) > 0;
}

type Log = (message: string, error: unknown) => void;

export function createExploreCache<T>({
  store,
  compute,
  warn = (m, e) => console.warn(m, e),
}: {
  store: ExploreCacheStore;
  compute: () => Promise<T>;
  warn?: Log;
}) {
  // One computation per generation in this process, however many requests miss together.
  let inflight: { gen: number | null; promise: Promise<T> } | null = null;

  const readGen = async () => Number(await store.get(EXPLORE_GEN_KEY)) || 0;

  async function get(): Promise<T> {
    let gen: number | null = null;
    try {
      gen = await readGen();
      const cached = await store.get(exploreDataKey(gen));
      if (cached) return JSON.parse(cached) as T;
    } catch (error) {
      warn("explore cache read failed:", error);
    }

    if (!inflight || inflight.gen !== gen) {
      const promise = compute().finally(() => {
        if (inflight?.promise === promise) inflight = null;
      });
      inflight = { gen, promise };
    }
    const data = await inflight.promise;

    if (gen !== null) {
      try {
        // Skip the write when an invalidation happened while computing: the data may be stale.
        if ((await readGen()) === gen) await store.set(exploreDataKey(gen), JSON.stringify(data));
      } catch (error) {
        warn("explore cache write failed:", error);
      }
    }
    return data;
  }

  /**
   * Drops the cached shelves. With `warm`, recomputes them right away so the next visitor
   * doesn't wait. Never throws: a failure here must not fail the write that triggered it.
   */
  async function invalidate({ warm = false }: { warm?: boolean } = {}): Promise<void> {
    try {
      const gen = await store.incr(EXPLORE_GEN_KEY);
      await store.del(exploreDataKey(gen - 1));
    } catch (error) {
      warn("explore cache invalidation failed:", error);
      return;
    }
    if (warm) {
      try {
        await get();
      } catch (error) {
        warn("explore cache warm-up failed:", error);
      }
    }
  }

  return { get, invalidate };
}
