"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
import { EventDetails } from "@/components/gameplay/EventDetails";
import { EventFormDialog } from "@/components/gameplay/EventFormDialog";
import { formatEventTitle } from "@/components/gameplay/format";
import { MediaGrid } from "@/components/gameplay/MediaGrid";
import { MediaUploader } from "@/components/gameplay/MediaUploader";
import { MediaViewer } from "@/components/gameplay/MediaViewer";
import { SharePanel } from "@/components/gameplay/SharePanel";
import { PlayList } from "@/components/gameplay/PlayList";
import { YargHistoryImport } from "@/components/gameplay/YargHistoryImport";
import type { AdminEventView, MediaView, PlayView } from "@/components/gameplay/types";

function EventContent({ id }: { id: string }) {
  const { t, locale } = useTranslations();
  const { hasRole } = useAuth();
  const router = useRouter();
  const [event, setEvent] = useState<AdminEventView | null>(null);
  const [media, setMedia] = useState<MediaView[]>([]);
  const [plays, setPlays] = useState<PlayView[]>([]);
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/gameplay/events/${id}`);
      if (res.status === 404) {
        setMissing(true);
        return;
      }
      if (!res.ok) throw new Error();
      const data = await res.json();
      setEvent(data.event);
      setMedia(data.media);
      setPlays(data.plays ?? []);
    } catch {
      toast.error(t("gameplay.loadError"));
    }
  }, [id, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data loaded on mount
    load();
  }, [load]);

  const remove = async () => {
    const res = await fetch(`/api/gameplay/events/${id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error(t("gameplay.deleteError"));
      return;
    }
    toast.success(t("gameplay.eventDeleted"));
    router.push("/admin/gameplay");
  };

  if (missing) {
    return (
      <div className="py-16 text-center space-y-4">
        <p className="text-muted-foreground">{t("gameplay.eventNotFound")}</p>
        <Button variant="outline" asChild>
          <Link href="/admin/gameplay">{t("gameplay.backToEvents")}</Link>
        </Button>
      </div>
    );
  }
  if (!event) return <Skeleton className="h-96 max-w-5xl mx-auto" />;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <Button variant="ghost" size="icon" asChild aria-label={t("gameplay.backToEvents")}>
          <Link href="/admin/gameplay">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <h1 className="flex-1 min-w-0 text-2xl font-bold break-words">{formatEventTitle(locale, event.locationName, event.startsAt)}</h1>
        <div className="flex flex-wrap gap-2">
          <YargHistoryImport event={event} onImported={setPlays} />
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" />
            {t("gameplay.edit")}
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="sm" className="text-destructive">
                <Trash2 className="h-4 w-4" />
                {t("gameplay.delete")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("gameplay.deleteEventTitle")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t("gameplay.deleteEventWarning", { count: media.length })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("gameplay.cancel")}</AlertDialogCancel>
                <AlertDialogAction onClick={remove}>{t("gameplay.delete")}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      <EventDetails event={event} />

      <MediaUploader eventId={event.id} onUploaded={load} />

      <MediaGrid media={media} onOpen={setViewing} />
      <MediaViewer media={media} index={viewing} onIndexChange={setViewing} editable onChanged={load} />

      <PlayList eventId={event.id} plays={plays} onChange={setPlays} />

      {hasRole("admin") && (
        <SharePanel
          eventId={event.id}
          shareToken={event.shareToken}
          onChange={(shareToken) => setEvent((e) => (e ? { ...e, shareToken } : e))}
        />
      )}

      {editing && <EventFormDialog open={editing} onOpenChange={setEditing} event={event} onSaved={setEvent} />}
    </div>
  );
}

export default function GameplayEventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <ProtectedRoute requiredRole="moderator">
      <EventContent id={id} />
    </ProtectedRoute>
  );
}
