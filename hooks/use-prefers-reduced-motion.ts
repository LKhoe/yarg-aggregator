"use client";

import { useMediaQuery } from "@/hooks/use-media-query";
import { useReduceEffects } from "@/hooks/use-reduce-effects";

/**
 * True when the user asked the OS/browser to reduce motion, or turned the site's
 * visual effects off. False during SSR.
 */
export function usePrefersReducedMotion(): boolean {
  const osReduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const effectsOff = useReduceEffects();
  return osReduce || effectsOff;
}
