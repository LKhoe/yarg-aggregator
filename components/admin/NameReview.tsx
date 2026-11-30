"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import type { ReviewSuggestion } from "@/services/names/review";

const KINDS = ["artist", "album", "genre"] as const;
type Kind = (typeof KINDS)[number];

function SuggestionCard({
  kind,
  suggestion,
  onDone,
}: {
  kind: Kind;
  suggestion: ReviewSuggestion;
  onDone: (signature: string) => void;
}) {
  const { t } = useTranslations();
  const [targetId, setTargetId] = useState(suggestion.members[0].id);
  const [included, setIncluded] = useState(() => new Set(suggestion.members.map((m) => m.id)));
  const [busy, setBusy] = useState(false);

  const memberIds = [...included].filter((id) => id !== targetId);

  const post = async (body: Record<string, unknown>, success: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/names", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ...body }),
      });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(success);
      onDone(suggestion.signature);
    } catch {
      toast.error(t("admin.names.error"));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string, on: boolean) =>
    setIncluded((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <Badge variant="secondary">
          {suggestion.reason === "collab" ? t("admin.names.reasonCollab") : t("admin.names.reasonLossy")}
        </Badge>
        <ul className="space-y-2">
          {suggestion.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 text-sm">
              <Checkbox
                checked={included.has(m.id) || m.id === targetId}
                disabled={m.id === targetId || busy}
                onCheckedChange={(v) => toggle(m.id, v === true)}
                aria-label={t("admin.names.include", { name: m.name })}
              />
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  type="radio"
                  name={`target-${suggestion.signature}`}
                  checked={m.id === targetId}
                  disabled={busy}
                  onChange={() => setTargetId(m.id)}
                  className="accent-primary"
                />
                <span className="truncate font-medium">{m.name}</span>
              </label>
              <span className="shrink-0 text-muted-foreground">{t("admin.names.songs", { count: m.songs })}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">{t("admin.names.hint")}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={busy || memberIds.length === 0}
            onClick={() => post({ action: "merge", targetId, memberIds }, t("admin.names.merged"))}
          >
            {t("admin.names.merge")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => post({ action: "ignore", signature: suggestion.signature }, t("admin.names.ignored"))}
          >
            {t("admin.names.ignore")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function NameReview() {
  const { t } = useTranslations();
  const [kind, setKind] = useState<Kind>("artist");
  const [suggestions, setSuggestions] = useState<ReviewSuggestion[] | null>(null);

  const load = useCallback(async () => {
    setSuggestions(null);
    try {
      const res = await fetch(`/api/admin/names?kind=${kind}`);
      if (!res.ok) throw new Error(String(res.status));
      setSuggestions((await res.json()).suggestions);
    } catch {
      toast.error(t("admin.names.error"));
      setSuggestions([]);
    }
  }, [kind, t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data loaded on mount/change; the loader's synchronous loading flag is intentional
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="tablist">
        {KINDS.map((k) => (
          <Button
            key={k}
            role="tab"
            aria-selected={k === kind}
            size="sm"
            variant={k === kind ? "default" : "outline"}
            onClick={() => setKind(k)}
          >
            {t(`admin.names.kind.${k}`)}
          </Button>
        ))}
      </div>

      {suggestions === null ? (
        <div className="space-y-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
      ) : suggestions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("admin.names.empty")}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t("admin.names.count", { count: suggestions.length })}</p>
          {suggestions.map((s) => (
            <SuggestionCard
              key={`${kind}:${s.signature}`}
              kind={kind}
              suggestion={s}
              onDone={(sig) => setSuggestions((prev) => prev?.filter((x) => x.signature !== sig) ?? null)}
            />
          ))}
        </>
      )}
    </div>
  );
}
