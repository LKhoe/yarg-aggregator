"use client";

import * as React from "react";
import { Upload } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { splitByAccept } from "@/lib/file-accept";
import { cn } from "@/lib/utils";

interface FileDropzoneProps {
  /** Same syntax as `<input accept>`; dropped files are filtered with it too. */
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  /** Receives only accepted files (never empty). */
  onFiles: (files: File[]) => void;
  /** What the zone expects, for the rejection message (e.g. "songcache.bin"). */
  expected: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

/**
 * A button that opens the file picker and also takes files dropped on it. It lights up while files
 * are dragged over it, filters them by `accept` and says which ones it refused. Touch devices have no
 * drag and drop, so there it is just the button.
 */
export function FileDropzone({
  accept,
  multiple = false,
  disabled = false,
  onFiles,
  expected,
  title,
  description,
  icon,
  className,
}: FileDropzoneProps) {
  const { t } = useTranslations();
  const input = React.useRef<HTMLInputElement>(null);
  const depth = React.useRef(0);
  const [over, setOver] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const descId = React.useId();
  const msgId = React.useId();

  const take = (list: FileList | null) => {
    const { accepted, rejected, extra } = splitByAccept(Array.from(list ?? []), accept, multiple);
    const notes: string[] = [];
    if (rejected.length > 0) {
      notes.push(t("dropzone.rejected", { names: rejected.map((f) => f.name).join(", "), expected }));
    }
    if (extra.length > 0 && accepted[0]) notes.push(t("dropzone.onlyOne", { name: accepted[0].name }));
    setMessage(notes.length > 0 ? notes.join(" ") : null);
    if (accepted.length > 0) onFiles(accepted);
  };

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  const leave = () => {
    depth.current = 0;
    setOver(false);
  };

  return (
    <div className={cn("space-y-1.5", className)}>
      <button
        type="button"
        disabled={disabled}
        aria-describedby={[description ? descId : null, message ? msgId : null].filter(Boolean).join(" ") || undefined}
        onClick={() => input.current?.click()}
        onDragEnter={(e) => {
          if (disabled || !hasFiles(e)) return;
          e.preventDefault();
          depth.current += 1;
          setOver(true);
        }}
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = disabled ? "none" : "copy";
        }}
        onDragLeave={() => {
          depth.current = Math.max(0, depth.current - 1);
          if (depth.current === 0) setOver(false);
        }}
        onDrop={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          leave();
          if (!disabled) take(e.dataTransfer.files);
        }}
        data-dragging={over || undefined}
        className={cn(
          "flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-input bg-muted/20 px-4 py-6 text-center text-sm transition-colors outline-none",
          "hover:border-primary/60 hover:bg-muted/40",
          "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
          "disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-input disabled:hover:bg-muted/20",
          "data-dragging:border-primary data-dragging:bg-primary/10",
        )}
      >
        <span className="text-muted-foreground" aria-hidden>
          {icon ?? <Upload className="h-6 w-6" />}
        </span>
        <span className="font-medium">{title}</span>
        {description && (
          <span id={descId} className="text-xs text-muted-foreground">
            {description}
          </span>
        )}
        <span className="text-xs text-muted-foreground pointer-coarse:hidden" aria-hidden>
          {over ? t("dropzone.release") : t("dropzone.dragHint")}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
      {message && (
        <p id={msgId} role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
    </div>
  );
}
