"use client";

import { use, useCallback, useEffect, useState } from "react";
import { Clapperboard, Lock } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EventDetails } from "@/components/gameplay/EventDetails";
import { formatEventTitle } from "@/components/gameplay/format";
import { MediaGrid } from "@/components/gameplay/MediaGrid";
import { MediaViewer } from "@/components/gameplay/MediaViewer";
import { PlayList } from "@/components/gameplay/PlayList";
import type { EventView, MediaView, PlayView } from "@/components/gameplay/types";

type State = { kind: "loading" } | { kind: "locked" } | { kind: "open"; event: EventView; media: MediaView[]; plays: PlayView[] };

export default function SharedEventPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { t, locale } = useTranslations();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/gameplay/share/${encodeURIComponent(token)}`).catch(() => null);
    if (res?.ok) {
      const data = await res.json();
      setState({ kind: "open", event: data.event, media: data.media, plays: data.plays ?? [] });
    } else {
      setState({ kind: "locked" });
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data loaded on mount
    load();
  }, [load]);

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/gameplay/share/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key }),
      });
      if (res.ok) {
        await load();
        return;
      }
      setError(res.status === 429 ? t("gameplay.shared.tooMany") : t("gameplay.shared.wrongKey"));
    } catch {
      setError(t("gameplay.shared.tooMany"));
    } finally {
      setBusy(false);
    }
  };

  if (state.kind === "loading") return <Skeleton className="h-64 max-w-md mx-auto" />;

  if (state.kind === "locked") {
    return (
      <Card className="max-w-md mx-auto">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="h-5 w-5" />
            {t("gameplay.shared.lockedTitle")}
          </CardTitle>
          <CardDescription>{t("gameplay.shared.lockedDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={unlock} className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="gp-key">{t("gameplay.share.key")}</Label>
              <Input
                id="gp-key"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                autoFocus
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "gp-key-error" : undefined}
              />
              {error && (
                <p id="gp-key-error" className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={busy || !key.trim()}>
              {t("gameplay.shared.open")}
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Clapperboard className="h-8 w-8 text-primary shrink-0" />
        <h1 className="text-2xl font-bold break-words">{formatEventTitle(locale, state.event.locationName, state.event.startsAt)}</h1>
      </div>
      <EventDetails event={state.event} />
      <MediaGrid media={state.media} onOpen={setViewing} />
      <MediaViewer media={state.media} index={viewing} onIndexChange={setViewing} />
      <PlayList plays={state.plays} />
    </div>
  );
}
