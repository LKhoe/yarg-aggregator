"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Copy, Link2, Link2Off, RefreshCw } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SHARE_KEY_MAX, SHARE_KEY_MIN } from "@/lib/gameplay";

/** Admin only: share the event through a link + a short key. The key is stored hashed, never shown again. */
export function SharePanel({
  eventId,
  shareToken,
  onChange,
}: {
  eventId: string;
  shareToken: string | null;
  onChange: (token: string | null) => void;
}) {
  const { t } = useTranslations();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const link = shareToken ? `${window.location.origin}/g/${shareToken}` : null;

  const save = async (newLink: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/gameplay/events/${eventId}/share`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, newLink }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t("gameplay.share.error"));
        return;
      }
      onChange(data.shareToken);
      toast.success(t("gameplay.share.saved"));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/gameplay/events/${eventId}/share`, { method: "DELETE" });
      if (!res.ok) {
        toast.error(t("gameplay.share.error"));
        return;
      }
      onChange(null);
      setKey("");
      toast.success(t("gameplay.share.stopped"));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link).catch(() => {});
    toast.success(t("gameplay.share.copied"));
  };

  const keyValid = key.trim().length >= SHARE_KEY_MIN;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Link2 className="h-4 w-4" />
          {t("gameplay.share.title")}
        </CardTitle>
        <CardDescription>{t("gameplay.share.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {link && (
          <div className="flex gap-2">
            <Input value={link} readOnly aria-label={t("gameplay.share.link")} onFocus={(e) => e.target.select()} />
            <Button variant="outline" size="icon" onClick={copy} aria-label={t("gameplay.share.copy")}>
              <Copy className="h-4 w-4" />
            </Button>
          </div>
        )}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (keyValid) void save(false);
          }}
        >
          <Label htmlFor="gp-share-key">{link ? t("gameplay.share.newKey") : t("gameplay.share.key")}</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="gp-share-key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              minLength={SHARE_KEY_MIN}
              maxLength={SHARE_KEY_MAX}
              autoComplete="off"
              className="flex-1 min-w-40"
              placeholder={t("gameplay.share.keyPlaceholder")}
            />
            <Button type="submit" disabled={busy || !keyValid}>
              {link ? t("gameplay.share.changeKey") : t("gameplay.share.enable")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("gameplay.share.keyHint", { min: SHARE_KEY_MIN })}</p>
        </form>
        {link && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy || !keyValid} onClick={() => save(true)}>
              <RefreshCw className="h-4 w-4" />
              {t("gameplay.share.newLink")}
            </Button>
            <Button variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={stop}>
              <Link2Off className="h-4 w-4" />
              {t("gameplay.share.stop")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
