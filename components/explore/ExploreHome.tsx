"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "@/hooks/use-translations";
import { CoverArt } from "@/components/explore/CoverArt";
import { Shelf, ShelfCard } from "@/components/explore/Shelf";
import type { SidebarList } from "@/components/explore/ExploreSidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { FAVORITES_ART, type ExploreCollection, type ExploreData } from "@/lib/explore";
import type { ProviderMusic } from "@/types";
import { cn } from "@/lib/utils";

const CHIPS = ["all", "genres", "artists", "decades"] as const;
type Chip = (typeof CHIPS)[number];

interface ExploreHomeProps {
  data: ExploreData | null;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  recent: ProviderMusic[];
  lists: SidebarList[];
  onOpen: (c: ExploreCollection) => void;
  onSelectSong: (song: ProviderMusic) => void;
}

interface Shortcut {
  key: string;
  title: string;
  art: ReactNode;
  collection: ExploreCollection;
}

/** The shelves view: filter chips, a grid of shortcuts and rows of genres, artists and decades. */
export function ExploreHome({ data, loading, error, onRetry, recent, lists, onOpen, onSelectSong }: ExploreHomeProps) {
  const { t } = useTranslations();
  const [chip, setChip] = useState<Chip>("all");
  const show = (c: Chip) => chip === "all" || chip === c;
  const songs = (count: number) => t("explore.songCount", { count: count.toLocaleString() });

  const shortcuts: Shortcut[] = [
    ...lists.slice(0, 4).map((l) => ({
      key: `list:${l.id}`,
      title: l.isFavorites ? t("explore.favorites") : l.name,
      art: <CoverArt name={l.isFavorites ? FAVORITES_ART : l.name} covers={l.isFavorites ? [] : l.covers} icon={l.isFavorites ? "heart" : "list"} sizes="64px" className="rounded-none shadow-none" />,
      collection: { kind: "list" as const, value: l.id },
    })),
    {
      key: "recent",
      title: t("explore.recent"),
      art: <CoverArt name="recent" covers={recent.map((s) => s.coverUrl).filter(Boolean).slice(0, 4)} sizes="64px" className="rounded-none shadow-none" />,
      collection: { kind: "recent" as const },
    },
    ...(data?.brazil
      ? [
          {
            key: "origin:br",
            title: t("explore.brazil.title"),
            art: <CoverArt name="brazil" covers={data.brazil.covers.slice(0, 4)} sizes="64px" className="rounded-none shadow-none" />,
            collection: { kind: "origin" as const, value: "br" as const },
          },
        ]
      : []),
    ...(data?.genres ?? []).map((g) => ({
      key: `genre:${g.name}`,
      title: g.name,
      art: <CoverArt name={g.name} covers={g.covers.slice(0, 1)} sizes="64px" className="rounded-none shadow-none" />,
      collection: { kind: "genre" as const, value: g.name },
    })),
  ].slice(0, 8);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("explore.filterShelves")}>
        {CHIPS.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={chip === c}
            onClick={() => setChip(c)}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
              chip === c ? "bg-foreground text-background" : "bg-foreground/10 hover:bg-foreground/15",
            )}
          >
            {t(`explore.chips.${c}`)}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <span>{t("explore.loadError")}</span>
          <Button size="sm" variant="outline" onClick={onRetry}>
            {t("explore.retry")}
          </Button>
        </div>
      )}

      {chip === "all" && (
        <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
          {loading && !data
            ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-14 rounded-md sm:h-16" />)
            : shortcuts.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => onOpen(s.collection)}
                  className="group flex h-14 items-center gap-3 overflow-hidden rounded-md bg-foreground/5 pr-3 text-left transition-colors hover:bg-foreground/10 sm:h-16"
                >
                  <div className="w-14 shrink-0 sm:w-16">{s.art}</div>
                  <span className="line-clamp-2 text-xs font-bold sm:text-sm">{s.title}</span>
                </button>
              ))}
        </div>
      )}

      {chip === "all" && recent.length > 0 && (
        <Shelf title={t("explore.recent")} onShowAll={() => onOpen({ kind: "recent" })}>
          {recent.map((s) => (
            <ShelfCard
              key={s.id ?? `${s.artist}-${s.name}`}
              title={s.name}
              subtitle={s.artist}
              onClick={() => onSelectSong(s)}
              art={<CoverArt name={s.name} covers={s.coverUrl ? [s.coverUrl] : []} />}
            />
          ))}
        </Shelf>
      )}

      {loading && !data && <ShelfSkeleton />}

      {data?.brazil && chip === "all" && (
        <Shelf title={t("explore.brazil.shelf")} onShowAll={() => onOpen({ kind: "origin", value: "br" })}>
          <ShelfCard
            title={t("explore.brazil.title")}
            subtitle={songs(data.brazil.count)}
            onClick={() => onOpen({ kind: "origin", value: "br" })}
            art={<CoverArt name="brazil" covers={data.brazil.covers} label="BR" />}
          />
          {data.brazil.artists.map((a) => (
            <ShelfCard
              key={a.name}
              title={a.name}
              subtitle={songs(a.count)}
              onClick={() => onOpen({ kind: "artist", value: a.name })}
              art={<CoverArt name={a.name} covers={a.covers.slice(0, 1)} round />}
            />
          ))}
        </Shelf>
      )}

      {data && show("genres") && data.genres.length > 0 && (
        <Shelf title={t("explore.byGenre")}>
          {data.genres.map((g) => (
            <ShelfCard
              key={g.name}
              title={g.name}
              subtitle={songs(g.count)}
              onClick={() => onOpen({ kind: "genre", value: g.name })}
              art={<CoverArt name={g.name} covers={g.covers} />}
            />
          ))}
        </Shelf>
      )}

      {data && show("artists") && data.artists.length > 0 && (
        <Shelf title={t("explore.byArtist")}>
          {data.artists.map((a) => (
            <ShelfCard
              key={a.name}
              title={a.name}
              subtitle={songs(a.count)}
              onClick={() => onOpen({ kind: "artist", value: a.name })}
              art={<CoverArt name={a.name} covers={a.covers.slice(0, 1)} round />}
            />
          ))}
        </Shelf>
      )}

      {data && show("decades") && data.decades.length > 0 && (
        <Shelf title={t("explore.byDecade")}>
          {data.decades.map((d) => (
            <ShelfCard
              key={d.decade}
              title={t("explore.decade", { decade: d.decade })}
              subtitle={songs(d.count)}
              onClick={() => onOpen({ kind: "decade", value: d.decade })}
              art={<CoverArt name={`decade-${d.decade}`} covers={d.covers} label={decadeShort(d.decade)} />}
            />
          ))}
        </Shelf>
      )}
    </div>
  );
}

/** 1980 → "80s", 2010 → "2010s". */
export function decadeShort(decade: number): string {
  return decade < 2000 ? `${String(decade).slice(2)}s` : `${decade}s`;
}

function ShelfSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-7 w-48" />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="w-36 shrink-0 space-y-2 p-2 sm:w-44">
            <Skeleton className="aspect-square w-full rounded-md" />
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}
