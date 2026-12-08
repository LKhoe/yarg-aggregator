"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { Copy, History, Loader2 } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { YargHistoryError, eventPlayWindow, type YargPlay } from "@/lib/yarg-history";
import { MAX_PLAYS_PER_IMPORT } from "@/lib/gameplay";
import { PlayPlayers } from "./PlayList";
import type { EventView, PlayView } from "./types";

const PATHS = [
  { os: "windows", icon: "/operational-systems/windows.svg", path: "%userprofile%\\AppData\\LocalLow\\YARC\\YARG\\release\\scores\\scores.db" },
  { os: "macos", icon: "/operational-systems/macos.svg", path: "~/Library/Application Support/YARC/YARG/release/scores/scores.db" },
  { os: "linux", icon: "/operational-systems/linux.svg", path: "~/.config/unity3d/YARC/YARG/release/scores/scores.db" },
] as const;

type State =
  | { kind: "pick" }
  | { kind: "reading" }
  | { kind: "preview"; plays: YargPlay[]; selected: Set<string> }
  | { kind: "saving"; plays: YargPlay[]; selected: Set<string> };

/**
 * Imports the songs played at the event from YARG's score history (scores.db). The file is
 * read in this browser; only the plays inside the event's time window, and ticked, are sent.
 */
export function YargHistoryImport({ event, onImported }: { event: EventView; onImported: (plays: PlayView[]) => void }) {
  const { t, locale } = useTranslations();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ kind: "pick" });
  const [error, setError] = useState<string | null>(null);
  const window_ = eventPlayWindow(event.startsAt, event.endsAt);
  const timeFmt = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });

  const reset = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setState({ kind: "pick" });
      setError(null);
    }
  };

  const read = async (file: File) => {
    setError(null);
    setState({ kind: "reading" });
    try {
      const { readYargHistoryFile } = await import("@/lib/yarg-history-client");
      const plays = (await readYargHistoryFile(file, window_)).slice(0, MAX_PLAYS_PER_IMPORT);
      setState({ kind: "preview", plays, selected: new Set(plays.map((p) => p.sourceKey)) });
    } catch (err) {
      setError(t(err instanceof YargHistoryError ? "gameplay.history.notScoresDb" : "gameplay.history.readError"));
      setState({ kind: "pick" });
    }
  };

  const toggle = (key: string, on: boolean) => {
    if (state.kind !== "preview") return;
    const selected = new Set(state.selected);
    if (on) selected.add(key);
    else selected.delete(key);
    setState({ ...state, selected });
  };

  const save = async () => {
    if (state.kind !== "preview") return;
    const plays = state.plays.filter((p) => state.selected.has(p.sourceKey));
    if (plays.length === 0) return;
    setState({ ...state, kind: "saving" });
    try {
      const res = await fetch(`/api/gameplay/events/${event.id}/plays`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plays }),
      });
      if (!res.ok) throw new Error();
      const data: { added: number; skipped: number; plays: PlayView[] } = await res.json();
      onImported(data.plays);
      toast.success(
        data.skipped > 0
          ? t("gameplay.history.importedSkipped", { added: data.added, skipped: data.skipped })
          : t("gameplay.history.imported", { added: data.added }),
      );
      reset(false);
    } catch {
      toast.error(t("gameplay.history.importError"));
      setState({ ...state, kind: "preview" });
    }
  };

  const copy = (path: string) => {
    navigator.clipboard.writeText(path).then(
      () => toast.success(t("cacheDeserializer.songcacheDialog.copiedToClipboard")),
      () => undefined,
    );
  };

  const busy = state.kind === "reading" || state.kind === "saving";
  const selectedCount = state.kind === "preview" || state.kind === "saving" ? state.selected.size : 0;

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <History className="h-4 w-4" />
        {t("gameplay.history.importButton")}
      </Button>
      <Dialog open={open} onOpenChange={(next) => !busy && reset(next)}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("gameplay.history.dialogTitle")}</DialogTitle>
            <DialogDescription>{t("gameplay.history.dialogDescription")}</DialogDescription>
          </DialogHeader>

          {state.kind === "pick" || state.kind === "reading" ? (
            <div className="space-y-4 text-sm">
              <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
                <p className="font-semibold">{t("gameplay.history.whereTitle")}</p>
                {PATHS.map(({ os, icon, path }) => (
                  <div key={os} className="space-y-1">
                    <div className="flex items-center gap-1">
                      <Image src={icon} alt="" className="h-4 w-4" width={16} height={16} />
                      <p className="font-medium">{t(`cacheDeserializer.songcacheDialog.${os}`)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 break-all rounded bg-muted px-3 py-2 text-xs">{path}</code>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="shrink-0"
                        aria-label={t("a11y.copyPath")}
                        onClick={() => copy(path)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
                <p className="border-t pt-3 text-xs text-muted-foreground">
                  {t("gameplay.history.windowsHint")} {t("gameplay.history.closeYargHint")}
                </p>
              </div>

              <input
                ref={input}
                type="file"
                accept=".db,application/vnd.sqlite3,application/x-sqlite3"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void read(file);
                }}
              />
              <Button className="w-full" disabled={busy} onClick={() => input.current?.click()}>
                {state.kind === "reading" && <Loader2 className="h-4 w-4 animate-spin" />}
                {state.kind === "reading" ? t("gameplay.history.reading") : t("gameplay.history.chooseFile")}
              </Button>
              {error && (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              )}
            </div>
          ) : state.plays.length === 0 ? (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                {t("gameplay.history.noneInWindow", {
                  from: timeFmt.format(window_.from),
                  to: timeFmt.format(window_.to),
                })}
              </p>
              <Button variant="outline" onClick={() => setState({ kind: "pick" })}>
                {t("gameplay.history.chooseAnother")}
              </Button>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-muted-foreground">
                  {t("gameplay.history.found", { count: state.plays.length })}
                </p>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setState({ ...state, selected: new Set(state.plays.map((p) => p.sourceKey)) })}
                  >
                    {t("gameplay.history.selectAll")}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => setState({ ...state, selected: new Set() })}>
                    {t("gameplay.history.selectNone")}
                  </Button>
                </div>
              </div>
              <ul className="divide-y rounded-md border">
                {[...state.plays].reverse().map((p) => {
                  const id = `yh-${p.sourceKey}`;
                  return (
                    <li key={p.sourceKey} className="flex items-start gap-3 p-3">
                      <Checkbox
                        id={id}
                        className="mt-0.5"
                        checked={state.selected.has(p.sourceKey)}
                        disabled={busy}
                        onCheckedChange={(v) => toggle(p.sourceKey, v === true)}
                      />
                      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer space-y-1">
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="tabular-nums text-xs text-muted-foreground">
                            {timeFmt.format(new Date(p.playedAt))}
                          </span>
                          <span className="font-medium break-words">{p.title}</span>
                          {p.artist && <span className="text-muted-foreground break-words">{p.artist}</span>}
                        </span>
                        <PlayPlayers players={p.players} />
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {(state.kind === "preview" || state.kind === "saving") && state.plays.length > 0 && (
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => reset(false)}>
                {t("gameplay.cancel")}
              </Button>
              <Button disabled={busy || selectedCount === 0} onClick={save}>
                {state.kind === "saving" && <Loader2 className="h-4 w-4 animate-spin" />}
                {t("gameplay.history.save", { count: selectedCount })}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
