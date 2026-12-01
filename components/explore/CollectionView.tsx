"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { CoverArt } from "@/components/explore/CoverArt";
import { decadeShort } from "@/components/explore/ExploreHome";
import type { SongSelectEvent } from "@/components/data-table/MusicTable";
import { hueFor, type ExploreCollection } from "@/lib/explore";

const MusicTable = dynamic(() => import("@/components/data-table/MusicTable"), {
  loading: () => <div className="h-96 animate-pulse rounded-lg bg-muted" />,
  ssr: false,
});

interface CollectionViewProps {
  collection: ExploreCollection;
  title: string;
  covers: string[];
  /** Name the colours are derived from (defaults to the title). */
  artName?: string;
  /** Icon shown when there are no covers (lists only). */
  icon?: "list" | "heart";
  onBack: () => void;
  onSongSelect: (event: SongSelectEvent) => void;
  externalFilter: { artist?: string; genre?: string; album?: string; charter?: string } | null;
}

/** A card opened in place: a coloured header like a playlist page, then the music table already filtered. */
export function CollectionView({
  collection,
  title,
  covers,
  artName,
  icon,
  onBack,
  onSongSelect,
  externalFilter,
}: CollectionViewProps) {
  const { t } = useTranslations();
  const [total, setTotal] = useState<number | null>(null);
  const hue = hueFor(artName ?? title);
  const scope =
    collection.kind === "decade"
      ? { decade: collection.value }
      : collection.kind === "list"
        ? { listId: collection.value }
        : collection.kind === "origin"
          ? { origin: collection.value }
          : undefined;

  return (
    <div className="space-y-4">
      <header
        className="relative -mx-3 -mt-3 overflow-hidden rounded-t-xl px-4 pb-6 pt-4 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pb-8"
        style={{
          background: `linear-gradient(180deg, oklch(0.55 0.16 ${hue} / 0.75) 0%, oklch(0.45 0.12 ${hue} / 0.35) 60%, transparent 100%)`,
        }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label={t("explore.back")}
          className="mb-4 flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white transition-colors hover:bg-black/60"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex items-end gap-4 sm:gap-6">
          <div className="w-28 shrink-0 sm:w-44">
            <CoverArt
              name={artName ?? title}
              covers={covers}
              round={collection.kind === "artist"}
              icon={icon ?? (collection.kind === "list" ? "list" : "music")}
              label={collection.kind === "decade" ? decadeShort(collection.value) : undefined}
              sizes="176px"
              className="shadow-2xl shadow-black/40"
            />
          </div>
          <div className="min-w-0 pb-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
              {t(`explore.kind.${collection.kind}`)}
            </p>
            <h1 className="mt-1 line-clamp-2 break-words text-3xl font-black tracking-tight sm:text-5xl lg:text-6xl">
              {title}
            </h1>
            <p className="mt-2 text-sm text-foreground/80">
              {total === null ? " " : t("explore.songCount", { count: total.toLocaleString() })}
            </p>
          </div>
        </div>
      </header>

      <MusicTable onTotalChange={setTotal} onSongSelect={onSongSelect} externalFilter={externalFilter} scope={scope} />
    </div>
  );
}
