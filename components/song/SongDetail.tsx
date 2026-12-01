"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { ProviderMusic } from "@/types";
import { useSession } from "@/lib/auth-client";
import { emitFavoriteChange, onFavoriteChange, requestToggleFavorite } from "@/lib/favorites";
import { spawnParticles } from "@/components/data-table/SongActions";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/hooks/use-translations";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardAction,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DifficultyMedal } from "@/components/ui/difficulty-medal";
import { InstrumentIcon } from "@/components/ui/instrument-icon";
import {
  X,
  Download,
  Music,
  Calendar,
  User,
  CheckCircle,
  Heart,
  ChevronRight,
} from "lucide-react";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import { AlbumImage } from "@/components/ui/album-image";
import PlatformLinks from "./PlatformLinks";
import SongLyrics from "./SongLyrics";

const INSTRUMENTS = ["guitar", "bass", "drums", "vocals", "keys"] as const;

interface SongDetailProps {
  song: ProviderMusic | null;
  onClose: () => void;
  onApplyFilters?: (filters: {
    artist?: string;
    genre?: string;
    album?: string;
    charter?: string;
  }) => void;
}

/** Heart toggle for the song shown in the card; follows changes made in the table rows too. */
function FavoriteButton({ songId, initial }: { songId: string; initial: boolean }) {
  const { t } = useTranslations();
  const [favorited, setFavorited] = useState(initial);
  const [busy, setBusy] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const heartRef = useRef<SVGSVGElement>(null);

  useEffect(
    () => onFavoriteChange((c) => c.songId === songId && setFavorited(c.isFavorited)),
    [songId],
  );

  const toggle = useCallback(async () => {
    if (busy) return;
    const next = !favorited;
    if (next && btnRef.current) {
      spawnParticles(btnRef.current);
      heartRef.current?.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.4)" }, { transform: "scale(0.9)" }, { transform: "scale(1)" }],
        { duration: 350, easing: "ease-out" },
      );
    }
    setFavorited(next); // optimistic
    setBusy(true);
    try {
      const isFavorited = await requestToggleFavorite(songId);
      emitFavoriteChange({ songId, isFavorited });
      toast.success(isFavorited ? t("songActions.addedToFavorites") : t("songActions.removedFromFavorites"));
    } catch {
      setFavorited(!next);
      toast.error(t("songActions.failedToUpdateFavorites"));
    } finally {
      setBusy(false);
    }
  }, [busy, favorited, songId, t]);

  const label = favorited ? t("songActions.removeFromFavorites") : t("songActions.addToFavorites");
  return (
    <Button
      ref={btnRef}
      variant="ghost"
      size="icon-sm"
      onClick={toggle}
      aria-label={label}
      aria-pressed={favorited}
      title={label}
      className="size-10 sm:size-8"
    >
      <Heart
        ref={heartRef}
        className={cn(
          "h-5 w-5 transition-colors duration-300 sm:h-4 sm:w-4",
          favorited ? "fill-red-500 text-red-500" : "text-foreground",
        )}
      />
    </Button>
  );
}

export default function SongDetail({
  song,
  onClose,
  onApplyFilters,
}: SongDetailProps) {
  const { t } = useTranslations();
  const { data: session } = useSession();

  if (!song) return null;

  return (
    <Card className="gradient-border">
      <CardHeader>
        <CardTitle className="text-sm font-semibold">
          {t("songDetail.title")}
        </CardTitle>
        <CardAction className="flex items-center gap-1">
          {session?.user && song.id && (
            <FavoriteButton key={song.id} songId={song.id} initial={!!song.favorited} />
          )}
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("a11y.close")}>
            <X className="h-4 w-4" />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Cover + Title */}
        <div className="flex gap-3">
          {song.coverUrl ? (
            <AlbumImage
              src={song.coverUrl}
              alt={song.name}
              size={80}
              className="rounded-lg"
            />
          ) : (
            <div className="h-20 w-20 rounded-lg bg-muted flex items-center justify-center shrink-0">
              <Music className="h-8 w-8 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <h3
              className={`font-semibold text-sm leading-tight truncate ${song.installed ? "text-green-600 dark:text-green-400" : ""}`}
            >
              {song.installed && (
                <CheckCircle className="h-3.5 w-3.5 inline mr-1" />
              )}
              {song.name}
            </h3>
            <button
              className="block text-sm text-muted-foreground truncate cursor-pointer hover:underline text-left"
              onClick={() => onApplyFilters?.({ artist: song.artist })}
            >
              {song.artist}
            </button>
            {song.album && (
              <button
                className="block text-xs text-muted-foreground truncate cursor-pointer hover:underline text-left"
                onClick={() =>
                  onApplyFilters?.({ album: song.album ?? undefined })
                }
              >
                {song.album}
              </button>
            )}
          </div>
        </div>

        {/* Metadata */}
        <div className="flex flex-wrap gap-1.5">
          {song.genre && (
            <Badge
              variant="secondary"
              className="text-xs cursor-pointer hover:opacity-80"
              onClick={() =>
                onApplyFilters?.({ genre: song.genre ?? undefined })
              }
            >
              {song.genre}
            </Badge>
          )}
          {song.year && (
            <Badge variant="outline" className="text-xs">
              <Calendar className="h-3 w-3 mr-1" />
              {song.year}
            </Badge>
          )}
          {song.charter && (
            <Badge
              variant="outline"
              className="text-xs cursor-pointer hover:opacity-80"
              onClick={() =>
                onApplyFilters?.({ charter: song.charter ?? undefined })
              }
            >
              <User className="h-3 w-3 mr-1" />
              {song.charter}
            </Badge>
          )}
          {song.installed && (
            <Badge
              variant="default"
              className="text-xs bg-green-600 hover:bg-green-700"
            >
              <CheckCircle className="h-3 w-3 mr-1" />
              {t("songDetail.installed")}
            </Badge>
          )}
        </div>

        {/* Instruments */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            {t("songDetail.instruments")}
          </p>
          <div className="flex flex-wrap gap-2">
            {INSTRUMENTS.map((inst) => {
              const diff = song.instruments[inst];
              if (diff === null) return null;
              const iconName = inst === "vocals" && song.vocalParts && song.vocalParts > 1 ? (song.vocalParts >= 3 ? "harmony_3" : "harmony_2") : inst;
              return (
                <div key={inst} className="flex items-center gap-1.5 text-xs">
                  <DifficultyMedal
                    level={diff}
                    size="sm"
                    icon={<InstrumentIcon instrument={iconName} />}
                  />
                  <div className="flex flex-col">
                    <span className="capitalize font-medium">
                      {inst === "vocals" && song.vocalParts && song.vocalParts > 1
                        ? t(`table.instrumentsObj.harmony`, { defaultMessage: "Harmony" })
                        : t(`table.instrumentsObj.${inst}`)}
                    </span>
                    <span className="text-muted-foreground">{diff}/7</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Download Links */}
        {song.downloadUrls && song.downloadUrls.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="flex w-full items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors group">
              <ChevronRight className="h-3.5 w-3.5 transition-transform group-data-[state=open]:rotate-90" />
              {t("songDetail.downloads")}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="flex flex-col gap-1.5 mt-2">
                {song.downloadUrls.map((dl) => (
                  <Button
                    key={dl.url}
                    variant="outline"
                    size="sm"
                    className="w-full justify-start text-xs"
                    asChild
                  >
                    <a href={dl.url} target="_blank" rel="noopener noreferrer">
                      <Download className="h-3.5 w-3.5 mr-2" />
                      {dl.source}
                    </a>
                  </Button>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        )}

        {/* Platform Links */}
        <PlatformLinks
          key={`platform-${song.name}-${song.artist}`}
          songName={song.name}
          artistName={song.artist}
        />

        {/* Lyrics */}
        <SongLyrics
          key={`lyrics-${song.name}-${song.artist}`}
          songName={song.name}
          artistName={song.artist}
        />
      </CardContent>
    </Card>
  );
}
