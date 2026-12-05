"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { Copy, Terminal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  buildMoveScript,
  detectShell,
  type MoveShell,
} from "@/services/cache-reader/move-commands";
import { useTranslations } from "@/hooks/use-translations";

interface MoveCommandsProps {
  paths: string[];
  /** Folder created under the user's home that receives the songs */
  folderName: string;
}

/** Terminal script (PowerShell or sh) that moves the listed songs out to one folder */
export function MoveCommands({ paths, folderName }: MoveCommandsProps) {
  const { t } = useTranslations();
  const [shell, setShell] = useState<MoveShell>(() => detectShell(paths));
  const { script, count } = useMemo(
    () => buildMoveScript(paths, shell, folderName),
    [paths, shell, folderName],
  );

  const options: { value: MoveShell; label: string; icons: string[] }[] = [
    { value: "powershell", label: t("cacheDeserializer.moveCommands.windows"), icons: ["windows"] },
    { value: "posix", label: t("cacheDeserializer.moveCommands.macLinux"), icons: ["macos", "linux"] },
  ];

  return (
    <div className="space-y-2 rounded-lg border bg-background/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Terminal className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="flex-1 text-sm font-medium">
          {t("cacheDeserializer.moveCommands.title")}
        </span>
        <div role="radiogroup" className="flex gap-1">
          {options.map((o) => (
            <Button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={shell === o.value}
              size="sm"
              variant={shell === o.value ? "secondary" : "ghost"}
              className="h-7 gap-1 px-2 text-xs"
              onClick={() => setShell(o.value)}
            >
              {o.icons.map((icon) => (
                <Image
                  key={icon}
                  src={`/operational-systems/${icon}.svg`}
                  alt=""
                  width={12}
                  height={12}
                  className="h-3 w-3"
                />
              ))}
              {o.label}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          shell === "powershell"
            ? "cacheDeserializer.moveCommands.hintWindows"
            : "cacheDeserializer.moveCommands.hintMacLinux",
          { folder: folderName },
        )}
      </p>
      <pre className="max-h-40 overflow-auto rounded bg-muted px-3 py-2 text-[11px] leading-relaxed">
        <code>{script}</code>
      </pre>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() => {
          navigator.clipboard.writeText(script);
          toast.success(t("cacheDeserializer.moveCommands.copied", { count }));
        }}
      >
        <Copy className="mr-2 h-4 w-4" />
        {t("cacheDeserializer.moveCommands.copy", { count })}
      </Button>
    </div>
  );
}
