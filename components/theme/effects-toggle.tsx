"use client";

import { Sparkles, ZapOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslations } from "@/hooks/use-translations";
import { useReduceEffects } from "@/hooks/use-reduce-effects";
import { setReduceEffects } from "@/lib/visual-effects";

/** Turns the animated backgrounds, blur and decorative animations off (weak GPUs) */
export function EffectsToggle() {
  const reduced = useReduceEffects();
  const { t } = useTranslations();
  const label = reduced
    ? t("screenReader.enableEffects")
    : t("screenReader.disableEffects");

  return (
    <Button
      variant="outline"
      size="icon"
      aria-pressed={reduced}
      title={label}
      onClick={() => setReduceEffects(!reduced)}
    >
      {reduced ? (
        <ZapOff className="h-[1.2rem] w-[1.2rem]" />
      ) : (
        <Sparkles className="h-[1.2rem] w-[1.2rem]" />
      )}
      <span className="sr-only">{label}</span>
    </Button>
  );
}
