"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Clock, Music, Trash2, X } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { formatDuration, parseDuration, MAX_SONGS_PER_MEDIA } from "@/lib/gameplay";
import { mediaFileUrl } from "@/lib/gameplay-client";
import { SongPicker } from "./SongPicker";
import type { MediaSongView, MediaView } from "./types";

interface MediaViewerProps {
  media: MediaView[];
  index: number | null;
  onIndexChange: (index: number | null) => void;
  /** Staff: edit caption and songs, delete. */
  editable?: boolean;
  onChanged?: () => void;
}

export function MediaViewer({ media, index, onIndexChange, editable, onChanged }: MediaViewerProps) {
  const { t } = useTranslations();
  const item = index !== null ? media[index] : undefined;
  const go = (delta: number) => {
    if (index === null) return;
    const next = index + delta;
    if (next >= 0 && next < media.length) onIndexChange(next);
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && onIndexChange(null)}>
      <DialogContent
        className="sm:max-w-4xl overflow-y-auto"
        onKeyDown={(e) => {
          if ((e.target as HTMLElement).closest("input,textarea,video")) return;
          if (e.key === "ArrowLeft") go(-1);
          if (e.key === "ArrowRight") go(1);
        }}
      >
        {item && (
          <ViewerBody
            key={item.id}
            item={item}
            position={`${index! + 1} / ${media.length}`}
            onPrev={index! > 0 ? () => go(-1) : undefined}
            onNext={index! < media.length - 1 ? () => go(1) : undefined}
            editable={editable}
            onChanged={onChanged}
            onDeleted={() => {
              onIndexChange(null);
              onChanged?.();
            }}
          />
        )}
        {!item && <DialogTitle className="sr-only">{t("gameplay.media")}</DialogTitle>}
      </DialogContent>
    </Dialog>
  );
}

interface ViewerBodyProps {
  item: MediaView;
  position: string;
  onPrev?: () => void;
  onNext?: () => void;
  editable?: boolean;
  onChanged?: () => void;
  onDeleted: () => void;
}

function ViewerBody({ item, position, onPrev, onNext, editable, onChanged, onDeleted }: ViewerBodyProps) {
  const { t } = useTranslations();
  const video = useRef<HTMLVideoElement>(null);
  const [editing, setEditing] = useState(false);

  const seek = (seconds: number) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = seconds;
    void v.play().catch(() => {});
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 pr-8">
        <DialogTitle className="truncate">{item.caption || t(item.kind === "video" ? "gameplay.video" : "gameplay.photo")}</DialogTitle>
        <span className="text-xs text-muted-foreground shrink-0">{position}</span>
      </div>
      <DialogDescription className="sr-only">{t("gameplay.viewerDescription")}</DialogDescription>

      <div className="relative flex items-center justify-center rounded-md bg-black">
        {item.kind === "video" ? (
          <video
            ref={video}
            src={mediaFileUrl(item.id)}
            poster={item.hasThumb ? mediaFileUrl(item.id, true) : undefined}
            controls
            playsInline
            preload="metadata"
            className="max-h-[60dvh] w-full"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- streamed from our own API, sizes vary
          <img src={mediaFileUrl(item.id)} alt={item.caption ?? ""} className="max-h-[60dvh] w-auto object-contain" />
        )}
        {onPrev && (
          <Button
            variant="secondary"
            size="icon"
            className="absolute left-2 top-1/2 -translate-y-1/2 opacity-80"
            onClick={onPrev}
            aria-label={t("gameplay.previous")}
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
        )}
        {onNext && (
          <Button
            variant="secondary"
            size="icon"
            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-80"
            onClick={onNext}
            aria-label={t("gameplay.next")}
          >
            <ChevronRight className="h-5 w-5" />
          </Button>
        )}
      </div>

      {editing ? (
        <MediaEditor
          item={item}
          currentTime={() => (video.current ? Math.floor(video.current.currentTime) : 0)}
          onDone={(saved) => {
            setEditing(false);
            if (saved) onChanged?.();
          }}
        />
      ) : (
        <>
          <SongList songs={item.songs} onSeek={item.kind === "video" ? seek : undefined} />
          {editable && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2 text-xs text-muted-foreground">
                {item.kind === "video" && !item.compressed && <Badge variant="outline">{t("gameplay.notCompressed")}</Badge>}
              </div>
              <div className="flex gap-2">
                <DeleteMediaButton mediaId={item.id} onDeleted={onDeleted} />
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  {t("gameplay.editMedia")}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SongList({ songs, onSeek }: { songs: MediaSongView[]; onSeek?: (seconds: number) => void }) {
  const { t } = useTranslations();
  if (songs.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium flex items-center gap-1.5">
        <Music className="h-4 w-4" />
        {t("gameplay.songs.title")}
      </h3>
      <ul className="space-y-1">
        {songs.map((s, i) => (
          <li key={`${s.songId}-${i}`} className="flex items-center gap-2 text-sm">
            {s.startSeconds !== null && onSeek ? (
              <Button
                variant="secondary"
                size="sm"
                className="h-7 px-2 font-mono text-xs"
                onClick={() => onSeek(s.startSeconds!)}
                aria-label={t("gameplay.songs.jumpTo", { title: s.title })}
              >
                {formatDuration(s.startSeconds)}
              </Button>
            ) : null}
            <span className="min-w-0 truncate">
              <span className="font-medium">{s.title}</span>
              {s.artist && <span className="text-muted-foreground"> · {s.artist}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MediaEditor({
  item,
  currentTime,
  onDone,
}: {
  item: MediaView;
  currentTime: () => number;
  onDone: (saved: boolean) => void;
}) {
  const { t } = useTranslations();
  const [caption, setCaption] = useState(item.caption ?? "");
  const [songs, setSongs] = useState(
    item.songs.map((s) => ({ ...s, time: s.startSeconds !== null ? formatDuration(s.startSeconds) : "" })),
  );
  const [saving, setSaving] = useState(false);
  const isVideo = item.kind === "video";

  const invalid = songs.some((s) => s.time.trim() !== "" && parseDuration(s.time) === null);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/gameplay/media/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          caption,
          songs: songs.map((s) => ({ songId: s.songId, startSeconds: s.time.trim() ? parseDuration(s.time) : null })),
        }),
      });
      if (!res.ok) {
        toast.error((await res.json().catch(() => ({}))).error || t("gameplay.saveError"));
        return;
      }
      toast.success(t("gameplay.saved"));
      onDone(true);
    } catch {
      toast.error(t("gameplay.saveError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 rounded-md border p-3">
      <div className="space-y-2">
        <Label htmlFor="gp-caption">{t("gameplay.fields.caption")}</Label>
        <Input id="gp-caption" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={500} />
      </div>

      <div className="space-y-2">
        <Label>{t("gameplay.songs.title")}</Label>
        {isVideo && <p className="text-xs text-muted-foreground">{t("gameplay.songs.timeHint")}</p>}
        <ul className="space-y-2">
          {songs.map((s, i) => (
            <li key={`${s.songId}-${i}`} className="flex items-center gap-2">
              {isVideo && (
                <>
                  <Input
                    value={s.time}
                    onChange={(e) => setSongs((all) => all.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))}
                    placeholder="0:00"
                    className="w-20 font-mono"
                    aria-label={t("gameplay.songs.startTime")}
                    aria-invalid={s.time.trim() !== "" && parseDuration(s.time) === null}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    title={t("gameplay.songs.useCurrentTime")}
                    aria-label={t("gameplay.songs.useCurrentTime")}
                    onClick={() =>
                      setSongs((all) => all.map((x, j) => (j === i ? { ...x, time: formatDuration(currentTime()) } : x)))
                    }
                  >
                    <Clock className="h-4 w-4" />
                  </Button>
                </>
              )}
              <span className="min-w-0 flex-1 truncate text-sm">
                <span className="font-medium">{s.title}</span>
                {s.artist && <span className="text-muted-foreground"> · {s.artist}</span>}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("gameplay.songs.remove")}
                onClick={() => setSongs((all) => all.filter((_, j) => j !== i))}
              >
                <X className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
        {songs.length < MAX_SONGS_PER_MEDIA && (
          <SongPicker
            onPick={(song) => {
              const now = isVideo ? currentTime() : 0;
              setSongs((all) => [...all, { ...song, startSeconds: null, time: isVideo && now > 0 ? formatDuration(now) : "" }]);
            }}
          />
        )}
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => onDone(false)}>
          {t("gameplay.cancel")}
        </Button>
        <Button size="sm" onClick={save} disabled={saving || invalid}>
          {t("gameplay.save")}
        </Button>
      </div>
    </div>
  );
}

function DeleteMediaButton({ mediaId, onDeleted }: { mediaId: string; onDeleted: () => void }) {
  const { t } = useTranslations();
  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/gameplay/media/${mediaId}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast.success(t("gameplay.mediaDeleted"));
      onDeleted();
    } catch {
      toast.error(t("gameplay.deleteError"));
    } finally {
      setDeleting(false);
    }
  };
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-destructive" disabled={deleting}>
          <Trash2 className="h-4 w-4" />
          {t("gameplay.delete")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("gameplay.deleteMediaTitle")}</AlertDialogTitle>
          <AlertDialogDescription>{t("gameplay.deleteMediaWarning")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("gameplay.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={remove}>{t("gameplay.delete")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
