import type { FetchRunSnapshot, ProviderEvent, ProviderSource } from "@/types";
import type { RunControlStore } from "./run-control";

/** In-memory store for tests: same semantics as the Redis adapter, TTLs ignored */
export function createMemoryStore() {
  const locks = new Map<ProviderSource, string>();
  const cancels = new Set<ProviderSource>();
  const snapshots = new Map<ProviderSource, FetchRunSnapshot>();
  const paces = new Map<ProviderSource, number>();
  const listeners = new Set<(event: ProviderEvent) => void>();

  const store: RunControlStore = {
    async acquireLock(source, owner) {
      if (locks.has(source)) return false;
      locks.set(source, owner);
      return true;
    },
    async setLock(source, owner) {
      locks.set(source, owner);
    },
    async swapLock(source, from, to) {
      if (locks.get(source) !== from) return false;
      locks.set(source, to);
      return true;
    },
    async lockOwner(source) {
      return locks.get(source) ?? null;
    },
    async releaseLock(source, owner) {
      if (locks.get(source) !== owner) return false;
      locks.delete(source);
      return true;
    },
    async setCancel(source) {
      cancels.add(source);
    },
    async clearCancel(source) {
      cancels.delete(source);
    },
    async isCancelRequested(source) {
      return cancels.has(source);
    },
    async getSnapshot(source) {
      return snapshots.get(source) ?? null;
    },
    async putSnapshot(snapshot) {
      snapshots.set(snapshot.source, snapshot);
      for (const listener of listeners) listener({ type: "snapshot", source: snapshot.source, run: snapshot });
    },
    async getPace(source) {
      return paces.get(source) ?? null;
    },
    async setPace(source, ms) {
      paces.set(source, ms);
    },
    async subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return { store, locks, cancels, snapshots, paces };
}
