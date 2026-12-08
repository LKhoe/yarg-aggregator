"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Upload, X, XCircle } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatBytes } from "@/lib/gameplay";
import { UploadError, preparePhoto, prepareVideo, uploadPhoto, uploadVideo } from "@/lib/gameplay-client";

type Stage = "waiting" | "compressing" | "uploading" | "done" | "error" | "canceled";

interface Job {
  id: number;
  file: File;
  stage: Stage;
  progress: number;
  /** Bytes actually sent (after compression). */
  sentSize?: number;
  compressed?: boolean;
  /** The browser couldn't decode the video (e.g. iPhone HEVC), so the original went up. */
  cannotConvert?: boolean;
  error?: string;
}

let nextJobId = 1;

/**
 * Pick videos/photos; each one is compressed in this tab, then sent. One file at a time: phones
 * have one hardware encoder and little memory. The tab must stay open until the list is done.
 */
export function MediaUploader({ eventId, onUploaded }: { eventId: string; onUploaded: () => void }) {
  const { t } = useTranslations();
  const input = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const queue = useRef<Job[]>([]);
  const running = useRef(false);
  const current = useRef<{ id: number; controller: AbortController } | null>(null);

  const update = (id: number, patch: Partial<Job>) =>
    setJobs((all) => all.map((j) => (j.id === id ? { ...j, ...patch } : j)));

  const errorText = (err: unknown) =>
    err instanceof UploadError ? `${t(`gameplay.errors.${err.code}`)}${err.code === "server" ? ` (${err.message})` : ""}` : String(err);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    try {
      while (queue.current.length > 0) {
        const job = queue.current.shift()!;
        const controller = new AbortController();
        current.current = { id: job.id, controller };
        try {
          if (job.file.type.startsWith("image/")) {
            update(job.id, { stage: "compressing", progress: 0 });
            const photo = await preparePhoto(job.file);
            update(job.id, { stage: "uploading", sentSize: photo.size });
            await uploadPhoto(eventId, photo, null, controller.signal);
          } else {
            update(job.id, { stage: "compressing", progress: 0 });
            const video = await prepareVideo(job.file, (p) => update(job.id, { progress: p }), controller.signal);
            update(job.id, {
              stage: "uploading",
              progress: 0,
              sentSize: video.blob.size,
              compressed: video.compressed,
              cannotConvert: video.fallback === "undecodable",
            });
            await uploadVideo(eventId, video, null, (p) => update(job.id, { progress: p }), controller.signal);
          }
          update(job.id, { stage: "done", progress: 1 });
          onUploaded();
        } catch (err) {
          if (err instanceof UploadError && err.code === "canceled") update(job.id, { stage: "canceled" });
          else {
            console.error("Upload failed", err);
            update(job.id, { stage: "error", error: errorText(err) });
            toast.error(t("gameplay.uploadFailed", { name: job.file.name }));
          }
        } finally {
          current.current = null;
        }
      }
    } finally {
      window.removeEventListener("beforeunload", warn);
      running.current = false;
    }
  };

  const add = (files: FileList | null) => {
    const accepted = Array.from(files ?? []).filter((f) => f.type.startsWith("video/") || f.type.startsWith("image/"));
    if (accepted.length === 0) return;
    const newJobs = accepted.map((file) => ({ id: nextJobId++, file, stage: "waiting" as Stage, progress: 0 }));
    queue.current.push(...newJobs);
    setJobs((all) => [...all, ...newJobs]);
    void run();
  };

  const cancel = (job: Job) => {
    if (current.current?.id === job.id) current.current.controller.abort();
    else {
      queue.current = queue.current.filter((j) => j.id !== job.id);
      update(job.id, { stage: "canceled" });
    }
  };

  const active = jobs.filter((j) => j.stage !== "done" && j.stage !== "canceled");
  const stageLabel = (j: Job) => {
    switch (j.stage) {
      case "compressing":
        return j.file.type.startsWith("image/") ? t("gameplay.upload.preparing") : t("gameplay.upload.compressing");
      case "uploading":
        return t("gameplay.upload.uploading");
      default:
        return t(`gameplay.upload.${j.stage}`);
    }
  };

  return (
    <div
      className="space-y-3 rounded-lg border border-dashed p-4"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        add(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          <p>{t("gameplay.upload.hint")}</p>
          {active.length > 0 && <p className="font-medium text-foreground">{t("gameplay.upload.keepOpen")}</p>}
        </div>
        <Button onClick={() => input.current?.click()}>
          <Upload className="h-4 w-4" />
          {t("gameplay.upload.button")}
        </Button>
        <input
          ref={input}
          type="file"
          accept="video/*,image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {jobs.length > 0 && (
        <ul className="space-y-2">
          {jobs.map((j) => (
            <li key={j.id} className="rounded-md bg-muted/50 p-2 text-sm">
              <div className="flex items-center gap-2">
                {j.stage === "done" ? (
                  <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                ) : j.stage === "error" || j.stage === "canceled" ? (
                  <XCircle className="h-4 w-4 text-muted-foreground shrink-0" />
                ) : (
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                )}
                <span className="min-w-0 flex-1 truncate">{j.file.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatBytes(j.file.size)}
                  {j.sentSize !== undefined && j.sentSize !== j.file.size && ` → ${formatBytes(j.sentSize)}`}
                </span>
                {(j.stage === "waiting" || j.stage === "compressing" || j.stage === "uploading") && (
                  <Button variant="ghost" size="icon-sm" onClick={() => cancel(j)} aria-label={t("gameplay.cancel")}>
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                <span className="shrink-0">{stageLabel(j)}</span>
                {(j.stage === "compressing" || j.stage === "uploading") && (
                  <>
                    <Progress value={Math.round(j.progress * 100)} className="h-1.5 flex-1" />
                    <span className="w-9 text-right">{Math.round(j.progress * 100)}%</span>
                  </>
                )}
                {j.stage === "uploading" && j.compressed === false && (
                  <span className="shrink-0">· {t("gameplay.notCompressed")}</span>
                )}
                {j.error && <span className="truncate text-destructive">{j.error}</span>}
              </div>
              {j.cannotConvert && <p className="mt-1 text-xs text-muted-foreground">{t("gameplay.cannotConvert")}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
