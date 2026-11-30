"use client";

import { useState } from "react";
import Image from "next/image";
import { Heart, ListMusic, Music } from "lucide-react";
import { hueFor } from "@/lib/explore";
import { cn } from "@/lib/utils";

interface CoverArtProps {
  name: string;
  covers?: string[];
  /** Icon used when there is no cover. */
  icon?: "music" | "list" | "heart";
  /** Large text shown over the gradient (e.g. "80s") when there is no cover. */
  label?: string;
  round?: boolean;
  sizes?: string;
  className?: string;
}

const ICONS = { music: Music, list: ListMusic, heart: Heart };

/** Square cover: a 2×2 mosaic with four covers, one image otherwise, a gradient when none. */
export function CoverArt({
  name,
  covers = [],
  icon = "music",
  label,
  round,
  sizes = "180px",
  className,
}: CoverArtProps) {
  const [broken, setBroken] = useState<string[]>([]);
  const usable = covers.filter((c) => !broken.includes(c));
  const hue = hueFor(name);
  const Icon = ICONS[icon];
  const onError = (src: string) => setBroken((b) => [...b, src]);

  return (
    <div
      className={cn(
        "relative aspect-square w-full overflow-hidden shadow-lg shadow-black/20",
        round ? "rounded-full" : "rounded-md",
        className,
      )}
      style={{
        background: `linear-gradient(135deg, oklch(0.62 0.17 ${hue}), oklch(0.38 0.14 ${(hue + 50) % 360}))`,
      }}
    >
      {usable.length >= 4 ? (
        <div className="grid h-full w-full grid-cols-2 grid-rows-2">
          {usable.slice(0, 4).map((src) => (
            <div key={src} className="relative">
              <Image src={src} alt="" fill sizes={sizes} className="object-cover" onError={() => onError(src)} />
            </div>
          ))}
        </div>
      ) : usable.length > 0 ? (
        <Image src={usable[0]} alt="" fill sizes={sizes} className="object-cover" onError={() => onError(usable[0])} />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-white/90">
          {label ? (
            <span className="text-3xl font-black tracking-tight drop-shadow sm:text-4xl">{label}</span>
          ) : (
            <Icon className="h-1/3 w-1/3" fill={icon === "heart" ? "currentColor" : "none"} />
          )}
        </div>
      )}
      {label && usable.length > 0 && (
        <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-0.5 text-lg font-black text-white backdrop-blur-sm">
          {label}
        </span>
      )}
    </div>
  );
}
