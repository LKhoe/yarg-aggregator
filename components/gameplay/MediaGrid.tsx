"use client";

import { Image as ImageIcon, Music, Play } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { formatDuration } from "@/lib/gameplay";
import { mediaFileUrl } from "@/lib/gameplay-client";
import type { MediaView } from "./types";

export function MediaGrid({ media, onOpen }: { media: MediaView[]; onOpen: (index: number) => void }) {
  const { t } = useTranslations();
  if (media.length === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t("gameplay.noMedia")}</p>;
  }
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {media.map((m, i) => (
        <li key={m.id}>
          <button
            type="button"
            onClick={() => onOpen(i)}
            className="group relative block aspect-video w-full overflow-hidden rounded-md bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={m.caption || t(m.kind === "video" ? "gameplay.video" : "gameplay.photo")}
          >
            {m.hasThumb ? (
              // eslint-disable-next-line @next/next/no-img-element -- streamed from our own API
              <img
                src={mediaFileUrl(m.id, true)}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover transition-transform group-hover:scale-105"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                {m.kind === "video" ? <Play className="h-8 w-8" /> : <ImageIcon className="h-8 w-8" />}
              </span>
            )}
            {m.kind === "video" && (
              <span className="absolute bottom-1 right-1 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
                <Play className="h-3 w-3" />
                {m.durationMs !== null ? formatDuration(m.durationMs / 1000) : null}
              </span>
            )}
            {m.songs.length > 0 && (
              <span className="absolute left-1 top-1 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
                <Music className="h-3 w-3" />
                {m.songs.length}
              </span>
            )}
            {m.caption && (
              <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-2 pb-1 pt-4 text-left text-xs text-white pr-16">
                {m.caption}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
