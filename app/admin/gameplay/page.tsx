"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, CalendarDays, Clapperboard, Link2, MapPin, Plus } from "lucide-react";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EventFormDialog } from "@/components/gameplay/EventFormDialog";
import { formatEventWhen } from "@/components/gameplay/format";
import { mediaFileUrl } from "@/lib/gameplay-client";
import type { EventListItem } from "@/components/gameplay/types";
import { useRouter } from "next/navigation";

function GameplayEventsContent() {
  const { t, locale } = useTranslations();
  const router = useRouter();
  const [events, setEvents] = useState<EventListItem[] | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/gameplay/events");
      if (!res.ok) throw new Error();
      setEvents((await res.json()).events);
    } catch {
      toast.error(t("gameplay.loadError"));
      setEvents([]);
    }
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data loaded on mount
    load();
  }, [load]);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label={t("a11y.goBack")}>
          <Link href="/admin">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <Clapperboard className="h-8 w-8 text-primary" />
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold">{t("gameplay.title")}</h1>
          <p className="text-muted-foreground">{t("gameplay.description")}</p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          {t("gameplay.newEvent")}
        </Button>
      </div>

      {events === null ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">{t("gameplay.noEvents")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {events.map((e) => (
            <Link key={e.id} href={`/admin/gameplay/${e.id}`}>
              <Card className="h-full overflow-hidden py-0 gap-0 hover:border-primary/50 transition-colors">
                <div className="aspect-video bg-muted">
                  {e.coverId ? (
                    // eslint-disable-next-line @next/next/no-img-element -- streamed from our own API
                    <img src={mediaFileUrl(e.coverId, true)} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-muted-foreground">
                      <Clapperboard className="h-10 w-10" />
                    </div>
                  )}
                </div>
                <CardContent className="space-y-1 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-semibold leading-tight">{e.title}</h2>
                    {e.shareToken && <Link2 className="h-4 w-4 shrink-0 text-primary" aria-label={t("gameplay.share.shared")} />}
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {formatEventWhen(locale, e.startsAt, e.endsAt)}
                  </p>
                  {e.locationName && (
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5" />
                      {e.locationName}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">{t("gameplay.mediaCount", { count: e.mediaCount })}</p>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}

      {creating && (
        <EventFormDialog
          open={creating}
          onOpenChange={setCreating}
          onSaved={(event) => router.push(`/admin/gameplay/${event.id}`)}
        />
      )}
    </div>
  );
}

export default function GameplayEventsPage() {
  return (
    <ProtectedRoute requiredRole="moderator">
      <GameplayEventsContent />
    </ProtectedRoute>
  );
}
