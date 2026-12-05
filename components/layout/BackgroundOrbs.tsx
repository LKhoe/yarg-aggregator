"use client";

import AuroraBackground from "@/components/layout/AuroraBackground";
import { GradientMesh } from "@/components/effects/GradientMesh";
import { useReduceEffects } from "@/hooks/use-reduce-effects";

export default function BackgroundOrbs() {
  // The aurora canvas redraws ~20 times a second: skip it entirely, not just hide it
  if (useReduceEffects()) return null;
  return (
    <>
      <GradientMesh />
      <AuroraBackground />
    </>
  );
}
