"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { OriginArtist, OriginFilter } from "@/lib/services/origin";

const FILTERS: OriginFilter[] = ["pending", "guess", "br", "search"];
type Choice = "br" | "not_br" | null;

function ArtistCard({
  artist,
  onDecided,
}: {
  artist: OriginArtist;
  onDecided: (id: string, next: { origin: string | null; source: string | null }) => void;
}) {
  const { t } = useTranslations();
  const [busy, setBusy] = useState(false);
  const r = artist.report;

  const decide = async (origin: Choice) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/origins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ artistId: artist.id, origin }),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(t("admin.decisions.origin.saved"));
      onDecided(artist.id, await res.json());
    } catch {
      toast.error(t("admin.decisions.origin.error"));
    } finally {
      setBusy(false);
    }
  };

  const status = artist.origin ?? "none";
  const genres = [...r.brazilGenres, ...r.brazilianStyleGenres, ...r.portugalGenres];

  return (
    <Card>
      <CardContent className="space-y-2 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-medium">{artist.name}</span>
          <span className="shrink-0 text-sm text-muted-foreground">{t("admin.names.songs", { count: artist.songs })}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant={artist.origin === "br" ? "default" : "secondary"}>{t(`admin.decisions.origin.status.${status}`)}</Badge>
          {artist.source && <Badge variant="outline">{t(`admin.decisions.origin.source.${artist.source}`)}</Badge>}
          {r.portugalGenres.length > 0 && <Badge variant="destructive">{t("admin.decisions.origin.portugal")}</Badge>}
        </div>
        <p className="text-xs text-muted-foreground">
          {t("admin.decisions.origin.portuguese", { count: r.portugueseSongs, total: r.songs })}
          {genres.length > 0 && ` · ${t("admin.decisions.origin.genres", { genres: genres.join(", ") })}`}
        </p>
        {r.examples.length > 0 && <p className="line-clamp-2 text-xs italic text-muted-foreground">{r.examples.join(" · ")}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" disabled={busy || (artist.origin === "br" && artist.source === "admin")} onClick={() => decide("br")}>
            {t("admin.decisions.origin.markBr")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || (artist.origin === "not_br" && artist.source === "admin")}
            onClick={() => decide("not_br")}
          >
            {t("admin.decisions.origin.markNotBr")}
          </Button>
          {(artist.source === "admin" || artist.source === "guess") && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => decide(null)}>
              {t("admin.decisions.origin.reset")}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** Which artists are Brazilian: the detector's review queue, the initial guesses, and a search. */
export default function OriginReview() {
  const { t } = useTranslations();
  const [filter, setFilter] = useState<OriginFilter>("pending");
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  const [artists, setArtists] = useState<OriginArtist[] | null>(null);

  const load = useCallback(async () => {
    setArtists(null);
    if (filter === "search" && term.length < 2) return setArtists([]);
    try {
      const params = new URLSearchParams({ filter });
      if (filter === "search") params.set("q", term);
      const res = await fetch(`/api/admin/origins?${params}`);
      if (!res.ok) throw new Error(String(res.status));
      setArtists((await res.json()).artists);
    } catch {
      toast.error(t("admin.decisions.origin.error"));
      setArtists([]);
    }
  }, [filter, term, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data loaded on mount/change; the loader's synchronous loading flag is intentional
    load();
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(input.trim()), 300);
    return () => clearTimeout(timer);
  }, [input]);

  const onDecided = (id: string, next: { origin: string | null; source: string | null }) =>
    setArtists((prev) => {
      if (!prev) return prev;
      // The queue only holds undecided artists: a decision takes the row out of it.
      if (filter === "pending" && next.origin !== "pending") return prev.filter((a) => a.id !== id);
      return prev.map((a) => (a.id === id ? { ...a, ...next } : a));
    });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("admin.decisions.origin.description")}</p>
      <div className="flex flex-wrap gap-2" role="tablist">
        {FILTERS.map((f) => (
          <Button
            key={f}
            role="tab"
            aria-selected={f === filter}
            size="sm"
            variant={f === filter ? "default" : "outline"}
            onClick={() => setFilter(f)}
          >
            {t(`admin.decisions.origin.filter.${f}`)}
          </Button>
        ))}
      </div>

      {filter === "search" && (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t("admin.decisions.origin.searchPlaceholder")}
            aria-label={t("admin.decisions.origin.searchPlaceholder")}
            maxLength={100}
            className="pl-9"
          />
        </div>
      )}

      {artists === null ? (
        <div className="space-y-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : artists.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {filter === "search" && term.length < 2 ? t("admin.decisions.origin.searchHint") : t("admin.decisions.origin.empty")}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t("admin.decisions.origin.count", { count: artists.length })}</p>
          {artists.map((a) => (
            <ArtistCard key={a.id} artist={a} onDecided={onDecided} />
          ))}
        </>
      )}
    </div>
  );
}
