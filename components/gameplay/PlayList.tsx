"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Bot, Music, Star, Trash2 } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AlbumImage } from "@/components/ui/album-image";
import { InstrumentIcon } from "@/components/ui/instrument-icon";
import { instrumentIconKey, type YargPlayer } from "@/lib/yarg-history";
import type { PlayView } from "./types";

const DIFFICULTY_SHORT: Record<string, string> = {
  Beginner: "B",
  Easy: "E",
  Medium: "M",
  Hard: "H",
  Expert: "X",
  ExpertPlus: "X+",
};

/** "ProGuitar_17Fret" → "Pro Guitar 17 Fret" (YARG's own instrument names) */
function instrumentLabel(instrument: string) {
  return instrument.replace(/_/g, " ").replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/(\d)([A-Z])/g, "$1 $2");
}

function Stars({ stars }: { stars: number }) {
  if (stars <= 0) return null;
  const gold = stars >= 6;
  return (
    <span
      className={`inline-flex items-center gap-0.5 tabular-nums ${gold ? "text-amber-500" : "text-muted-foreground"}`}
      aria-label={`${Math.min(stars, 5)}★${gold ? " gold" : ""}`}
    >
      <Star className={`h-3 w-3 ${gold ? "fill-current" : ""}`} />
      {Math.min(stars, 5)}
    </span>
  );
}

/** One chip per player: instrument, difficulty, %, stars, FC */
export function PlayPlayers({ players }: { players: YargPlayer[] }) {
  if (players.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {players.map((p, i) => (
        <span
          key={i}
          className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-1.5 py-0.5 text-xs"
          title={`${instrumentLabel(p.instrument)} · ${p.difficulty}${p.score ? ` · ${p.score.toLocaleString()}` : ""}`}
        >
          <InstrumentIcon instrument={instrumentIconKey(p.instrument)} className="size-4" />
          {p.name && <span className="max-w-28 truncate font-medium">{p.name}</span>}
          <span className="font-mono text-muted-foreground">{DIFFICULTY_SHORT[p.difficulty] ?? "?"}</span>
          {p.percent !== null && <span className="tabular-nums">{p.percent}%</span>}
          <Stars stars={p.stars} />
          {p.isFc && (
            <Badge variant="secondary" className="h-4 px-1 text-[10px]">
              FC
            </Badge>
          )}
        </span>
      ))}
    </span>
  );
}

/** Songs played at the event (imported from YARG's history), in the order they were played. */
export function PlayList({
  eventId,
  plays,
  onChange,
}: {
  eventId?: string;
  plays: PlayView[];
  /** Set (with eventId) on the admin page: each play can be removed */
  onChange?: (plays: PlayView[]) => void;
}) {
  const { t, locale } = useTranslations();
  const [removing, setRemoving] = useState<string | null>(null);
  if (plays.length === 0) return null;

  const days = new Set(plays.map((p) => new Date(p.playedAt).toDateString())).size;
  const timeFmt = new Intl.DateTimeFormat(locale, days > 1 ? { dateStyle: "short", timeStyle: "short" } : { timeStyle: "short" });

  const remove = async (id: string) => {
    if (!eventId || !onChange) return;
    setRemoving(id);
    try {
      const res = await fetch(`/api/gameplay/events/${eventId}/plays/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      onChange(plays.filter((p) => p.id !== id));
    } catch {
      toast.error(t("gameplay.deleteError"));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">
        {t("gameplay.history.sectionTitle")}{" "}
        <span className="text-sm font-normal text-muted-foreground">({plays.length})</span>
      </h2>
      <ol className="divide-y rounded-md border">
        {plays.map((p) => (
          <li key={p.id} className="flex items-start gap-3 p-3 text-sm">
            <span className="w-12 shrink-0 pt-0.5 tabular-nums text-xs text-muted-foreground sm:w-auto">
              {timeFmt.format(new Date(p.playedAt))}
            </span>
            <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded">
              {p.albumImageUrl ? (
                <AlbumImage src={p.albumImageUrl} alt={p.title} size={40} />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center bg-muted">
                  <Music className="h-4 w-4 text-muted-foreground" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium break-words">{p.title}</span>
                {p.artist && <span className="text-muted-foreground break-words">{p.artist}</span>}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {p.bandScore > 0 && <span className="tabular-nums">{p.bandScore.toLocaleString(locale)}</span>}
                <Stars stars={p.bandStars} />
                {p.songSpeed !== 1 && (
                  <span>{t("gameplay.history.speed", { speed: Math.round(p.songSpeed * 100) })}</span>
                )}
                {p.hasBots && (
                  <span className="inline-flex items-center gap-1">
                    <Bot className="h-3 w-3" />
                    {t("gameplay.history.bots")}
                  </span>
                )}
                {p.charter && <span className="break-words">{t("gameplay.history.charter", { charter: p.charter })}</span>}
              </div>
              <PlayPlayers players={p.players} />
            </div>
            {onChange && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-muted-foreground"
                aria-label={t("gameplay.history.remove", { title: p.title })}
                disabled={removing === p.id}
                onClick={() => remove(p.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
