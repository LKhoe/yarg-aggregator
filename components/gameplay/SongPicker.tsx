"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Input } from "@/components/ui/input";
import type { ProviderMusic } from "@/types";
import type { MediaSongView } from "./types";

interface SongPickerProps {
  onPick: (song: Omit<MediaSongView, "startSeconds">) => void;
}

/** Searches the song catalog (the public /api/music search) and returns the picked song. */
export function SongPicker({ onPick }: SongPickerProps) {
  const { t } = useTranslations();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProviderMusic[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ query: q, limit: "8", sortBy: "relevance" });
        const res = await fetch(`/api/music?${params}`, { signal: controller.signal });
        if (res.ok) setResults(((await res.json()).data ?? []) as ProviderMusic[]);
      } catch {
        // aborted or offline: keep the previous results
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const shown = query.trim().length < 2 ? [] : results;

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("gameplay.songs.searchPlaceholder")}
          className="pl-8"
          aria-label={t("gameplay.songs.searchPlaceholder")}
        />
      </div>
      {loading && shown.length === 0 && <p className="text-xs text-muted-foreground">{t("gameplay.songs.searching")}</p>}
      {shown.length > 0 && (
        <ul className="max-h-56 overflow-y-auto rounded-md border divide-y">
          {shown.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="group flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground"
                onClick={() => {
                  onPick({ songId: s.id!, title: s.name, artist: s.artist, albumImageUrl: s.coverUrl || null });
                  setQuery("");
                  setResults([]);
                }}
              >
                {s.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- remote album art, sizes vary by provider
                  <img src={s.coverUrl} alt="" className="h-8 w-8 rounded object-cover" loading="lazy" />
                ) : (
                  <div className="h-8 w-8 rounded bg-muted" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{s.name}</span>
                  <span className="block truncate text-xs text-muted-foreground group-hover:text-accent-foreground/80 group-focus-visible:text-accent-foreground/80">
                    {s.artist}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
