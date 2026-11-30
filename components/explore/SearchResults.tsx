"use client";

import { useEffect, useState } from "react";
import { SearchX } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { CoverArt } from "@/components/explore/CoverArt";
import { Shelf, ShelfCard } from "@/components/explore/Shelf";
import { Skeleton } from "@/components/ui/skeleton";
import type { ArtistHit, ExploreCollection } from "@/lib/explore";
import type { PaginatedResponse, ProviderMusic } from "@/types";

const SONG_HITS = 8;

interface Results {
  term: string;
  artists: ArtistHit[];
  songs: ProviderMusic[];
  songTotal: number;
  error: boolean;
}

/** Fetches artists and songs for a normalized term; aborts the previous term's requests. */
function useSearch(term: string) {
  const [results, setResults] = useState<Results | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const q = encodeURIComponent(term);
    const json = <T,>(url: string) =>
      fetch(url, { signal: ctrl.signal }).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(String(r.status)))));

    Promise.allSettled([
      json<{ artists: ArtistHit[] }>(`/api/explore/artists?q=${q}`),
      json<PaginatedResponse<ProviderMusic>>(`/api/music?query=${q}&limit=${SONG_HITS}&sortBy=relevance&sortOrder=desc`),
    ]).then(([a, s]) => {
      if (ctrl.signal.aborted) return;
      setResults({
        term,
        artists: a.status === "fulfilled" ? a.value.artists : [],
        songs: s.status === "fulfilled" ? s.value.data : [],
        songTotal: s.status === "fulfilled" ? s.value.total : 0,
        error: a.status === "rejected" && s.status === "rejected",
      });
    });
    return () => ctrl.abort();
  }, [term]);

  // Results of an older term are not shown while the new one loads
  return results?.term === term ? results : null;
}

interface SearchResultsProps {
  term: string;
  onOpen: (c: ExploreCollection) => void;
  onSelectSong: (song: ProviderMusic) => void;
}

/** Search view: matching artists (open their songs) and the best matching songs. */
export function SearchResults({ term, onOpen, onSelectSong }: SearchResultsProps) {
  const { t } = useTranslations();
  const results = useSearch(term);

  if (!results) return <ResultsSkeleton />;

  if (results.error) {
    return <p className="py-12 text-center text-sm text-muted-foreground">{t("explore.loadError")}</p>;
  }

  if (results.artists.length === 0 && results.songs.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <SearchX className="h-12 w-12 text-muted-foreground" />
        <p className="text-lg font-bold">{t("explore.search.noResults", { term })}</p>
        <p className="text-sm text-muted-foreground">{t("explore.search.noResultsHint")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {results.artists.length > 0 && (
        <Shelf title={t("explore.search.artists")}>
          {results.artists.map((a) => (
            <ShelfCard
              key={a.name}
              title={a.name}
              subtitle={t("explore.songCount", { count: a.count.toLocaleString() })}
              onClick={() => onOpen({ kind: "artist", value: a.name })}
              art={<CoverArt name={a.name} covers={a.cover ? [a.cover] : []} round />}
            />
          ))}
        </Shelf>
      )}

      {results.songs.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-end justify-between gap-4">
            <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{t("explore.search.songs")}</h2>
            {results.songTotal > results.songs.length && (
              <button
                type="button"
                onClick={() => onOpen({ kind: "search", value: term })}
                className="shrink-0 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground hover:underline"
              >
                {t("explore.search.allSongs", { count: results.songTotal.toLocaleString() })}
              </button>
            )}
          </div>
          <ul className="divide-y divide-border/40">
            {results.songs.map((song) => (
              <li key={song.id ?? `${song.artist}-${song.name}`} className="flex items-center gap-3 py-1.5">
                <button
                  type="button"
                  onClick={() => onSelectSong(song)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 text-left transition-colors hover:bg-foreground/5"
                >
                  <div className="w-11 shrink-0">
                    <CoverArt name={song.name} covers={song.coverUrl ? [song.coverUrl] : []} sizes="44px" className="rounded shadow-none" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{song.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[song.album, song.year].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onOpen({ kind: "artist", value: song.artist })}
                  className="hidden max-w-[40%] shrink-0 truncate text-sm text-muted-foreground hover:text-foreground hover:underline sm:block"
                >
                  {song.artist}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="space-y-8" aria-busy="true">
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="w-36 shrink-0 space-y-2 p-2 sm:w-44">
            <Skeleton className="aspect-square w-full rounded-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-md" />
        ))}
      </div>
    </div>
  );
}
