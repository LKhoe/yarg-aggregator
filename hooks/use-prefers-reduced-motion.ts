"use client";

import { useMediaQuery } from "@/hooks/use-media-query";

/** True when the user asked the OS/browser to reduce motion. False during SSR. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}
