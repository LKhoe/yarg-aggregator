import type Redis from "ioredis";
import {
  PROVIDER_EVENTS_CHANNEL,
  createRedisSubscriber,
  getRedisClient,
} from "@/lib/redis";
import type { FetchRunSnapshot, ProviderEvent, ProviderSource } from "@/types";
import type { RunControlStore } from "./run-control";

// Key names are shared with runs already in flight: do not change them.
// ioredis adds REDIS_KEY_PREFIX to KEYS passed to eval, so scripts get the bare key.
const key = {
  lock: (source: ProviderSource) => `provider:${source}:running`,
  cancel: (source: ProviderSource) => `provider:${source}:cancel`,
  snapshot: (source: ProviderSource) => `provider:${source}:progress`,
  pace: (source: ProviderSource) => `provider:${source}:pace`,
};

const COMPARE_AND_DELETE = `
if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end
return 0`;

const COMPARE_AND_SET = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  redis.call('set', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3]))
  return 1
end
return 0`;

export function createRedisStore(redis: Redis = getRedisClient()): RunControlStore {
  return {
    async acquireLock(source, owner, ttl) {
      return (await redis.set(key.lock(source), owner, "EX", ttl, "NX")) === "OK";
    },
    async setLock(source, owner, ttl) {
      await redis.set(key.lock(source), owner, "EX", ttl);
    },
    async swapLock(source, from, to, ttl) {
      return (await redis.eval(COMPARE_AND_SET, 1, key.lock(source), from, to, ttl)) === 1;
    },
    lockOwner: (source) => redis.get(key.lock(source)),
    async releaseLock(source, owner) {
      return (await redis.eval(COMPARE_AND_DELETE, 1, key.lock(source), owner)) === 1;
    },

    async setCancel(source, ttl) {
      await redis.set(key.cancel(source), "1", "EX", ttl);
    },
    async clearCancel(source) {
      await redis.del(key.cancel(source));
    },
    async isCancelRequested(source) {
      return Boolean(await redis.get(key.cancel(source)));
    },

    async getSnapshot(source) {
      const raw = await redis.get(key.snapshot(source));
      return raw ? (JSON.parse(raw) as FetchRunSnapshot) : null;
    },
    async putSnapshot(snapshot, ttl) {
      const json = JSON.stringify(snapshot);
      if (ttl) await redis.set(key.snapshot(snapshot.source), json, "EX", ttl);
      else await redis.set(key.snapshot(snapshot.source), json);
      const event: ProviderEvent = { type: "snapshot", source: snapshot.source, run: snapshot };
      await redis.publish(PROVIDER_EVENTS_CHANNEL, JSON.stringify(event));
    },

    async getPace(source) {
      const value = Number(await redis.get(key.pace(source)));
      return Number.isFinite(value) && value > 0 ? value : null;
    },
    async setPace(source, ms, ttl) {
      await redis.set(key.pace(source), String(ms), "EX", ttl);
    },

    async subscribe(listener) {
      // pub/sub needs its own connection
      const subscriber = createRedisSubscriber();
      subscriber.on("message", (_channel: string, message: string) => {
        try {
          listener(JSON.parse(message) as ProviderEvent);
        } catch {
          // malformed message or a closed stream: ignore
        }
      });
      await subscriber.subscribe(PROVIDER_EVENTS_CHANNEL);
      return () => {
        subscriber.unsubscribe(PROVIDER_EVENTS_CHANNEL).catch(() => {});
        subscriber.disconnect();
      };
    },
  };
}
