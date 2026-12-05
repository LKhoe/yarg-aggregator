"use client";

import { useSyncExternalStore } from "react";
import {
  getReduceEffects,
  subscribeReduceEffects,
} from "@/lib/visual-effects";

/** True when the visitor turned visual effects off on this device. False during SSR. */
export function useReduceEffects(): boolean {
  return useSyncExternalStore(
    subscribeReduceEffects,
    getReduceEffects,
    () => false,
  );
}
