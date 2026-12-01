"use client";

import Link from "next/link";
import { ArrowRight, Compass } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { useCountUp } from "@/hooks/use-count-up";
import { ParticleConstellation } from "@/components/effects/ParticleConstellation";
import { AudioWaveform } from "@/components/effects/AudioWaveform";
import { MagneticCard } from "@/components/effects/MagneticCard";

interface HeroProps {
  totalSongs: number;
}

export default function Hero({ totalSongs }: HeroProps) {
  const { t } = useTranslations();
  const animatedCount = useCountUp(totalSongs);

  return (
    <MagneticCard intensity={0}>
      <div
        className="relative overflow-hidden rounded-xl p-6 sm:p-10 border border-primary/20 ring-1 ring-inset dark:ring-white/5 ring-black/5"
        style={{
          background:
            "radial-gradient(ellipse at 20% 30%, oklch(0.65 0.25 280 / 0.15), transparent 60%), radial-gradient(ellipse at 80% 70%, oklch(0.55 0.22 200 / 0.1), transparent 60%), var(--card)",
        }}
      >
        <ParticleConstellation />
        <div className="absolute inset-0 bg-linear-to-r from-primary/5 to-transparent" />
        <div className="relative">
          <h2
            className="text-2xl sm:text-3xl font-bold tracking-tight mb-2 bg-linear-to-r from-foreground to-foreground/70 bg-clip-text text-transparent opacity-0"
            style={{ animation: "fade-slide-up 0.5s ease-out forwards" }}
          >
            {t("welcome.title")}
            {totalSongs > 0 && (
              <span
                className="text-xs sm:text-sm font-medium tabular-nums tracking-wide bg-primary/15 text-primary dark:text-primary-foreground dark:bg-primary/30 rounded-full px-2.5 py-0.5 ml-2 inline-block opacity-0 align-middle"
                style={{
                  animation: "fade-slide-up 0.5s ease-out 0.1s forwards",
                }}
              >
                {animatedCount.toLocaleString()} {t("welcome.songsCount")}
              </span>
            )}
          </h2>
          <p
            className="text-sm sm:text-base text-muted-foreground opacity-0"
            style={{ animation: "fade-slide-up 0.5s ease-out 0.2s forwards" }}
          >
            {t("welcome.description")}
          </p>
          <Link
            href="/explore"
            className="group/explore mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground opacity-0 shadow-lg shadow-primary/25 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.2)] transition-[background-color,transform] hover:scale-[1.03] hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ animation: "fade-slide-up 0.5s ease-out 0.3s forwards" }}
          >
            <Compass className="h-4 w-4" aria-hidden />
            {t("welcome.explore")}
            <ArrowRight className="h-4 w-4 transition-transform group-hover/explore:translate-x-0.5" aria-hidden />
          </Link>
        </div>
        <AudioWaveform className="mt-4 opacity-60" />
      </div>
    </MagneticCard>
  );
}
