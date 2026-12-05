"use client";

import { MotionConfig } from "motion/react";
import { useReduceEffects } from "@/hooks/use-reduce-effects";

/**
 * Makes every `motion` component skip transform/layout animations when the user
 * prefers reduced motion or turned the site's visual effects off.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  const reduce = useReduceEffects();
  return (
    <MotionConfig reducedMotion={reduce ? "always" : "user"}>
      {children}
    </MotionConfig>
  );
}
