"use client";

import React, { useState, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Upload,
  Music,
  AlertCircle,
  CheckCircle,
  ChevronRight,
  Copy,
  Database,
  Plus,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  CacheReadError,
  readYargCache,
  type InstalledSongRecord,
} from "@/services/cache-reader/deserializer";
import { findSameTitleGroups } from "@/services/cache-reader/same-title";
import { serializeInstalledSong } from "@/services/songs/serialization";
import { songKey } from "@/services/songs/normalize";
import { useTranslations } from "@/hooks/use-translations";
import Image from "next/image";
import { MoveCommands } from "./MoveCommands";
import { Checkbox } from "@/components/ui/checkbox";

interface SongDetail {
  title: string;
  artist: string;
}

interface ImportStats {
  added: number;
  updated: number;
  linked: number;
  details: {
    added: SongDetail[];
    updated: SongDetail[];
    linked: SongDetail[];
  };
}

interface ImportInstalledSongsResponse {
  success: boolean;
  stats?: ImportStats;
  error?: string;
}

interface Installation {
  id: string;
  name: string;
  path: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface DuplicateEntry {
  song: InstalledSongRecord;
  index: number;
  directory: string;
  instrumentCount: number;
  isBest: boolean;
}

interface DuplicateGroup {
  name: string;
  artist: string;
  entries: DuplicateEntry[];
}

function countInstruments(song: InstalledSongRecord): number {
  return Object.values(song.instruments).filter((d) => d !== null).length;
}

function findDuplicates(songs: InstalledSongRecord[]): DuplicateGroup[] {
  const groups = new Map<
    string,
    {
      name: string;
      artist: string;
      entries: { song: InstalledSongRecord; index: number }[];
    }
  >();

  for (let i = 0; i < songs.length; i++) {
    const song = songs[i];
    const key = songKey(song.title, song.artist);

    if (!groups.has(key)) {
      groups.set(key, {
        name: song.title,
        artist: song.artist,
        entries: [],
      });
    }
    groups.get(key)!.entries.push({ song, index: i });
  }

  const duplicates: DuplicateGroup[] = [];

  for (const group of groups.values()) {
    if (group.entries.length <= 1) continue;

    const entries: DuplicateEntry[] = group.entries.map((e) => ({
      song: e.song,
      index: e.index,
      directory: e.song.location,
      instrumentCount: countInstruments(e.song),
      isBest: false,
    }));

    // Find the best entry (most instruments, then most metadata)
    let bestIdx = 0;
    for (let i = 1; i < entries.length; i++) {
      if (entries[i].instrumentCount > entries[bestIdx].instrumentCount) {
        bestIdx = i;
      } else if (
        entries[i].instrumentCount === entries[bestIdx].instrumentCount
      ) {
        // Tiebreak: more metadata fields filled
        const metaCount = (s: InstalledSongRecord) => {
          let c = 0;
          if (s.album) c++;
          if (s.genre) c++;
          if (s.year) c++;
          if (s.charter) c++;
          return c;
        };
        if (metaCount(entries[i].song) > metaCount(entries[bestIdx].song)) {
          bestIdx = i;
        }
      }
    }
    entries[bestIdx].isBest = true;

    duplicates.push({
      name: group.name,
      artist: group.artist,
      entries,
    });
  }

  return duplicates;
}

export default function CacheDeserializer() {
  const { t } = useTranslations();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [songs, setSongs] = useState<InstalledSongRecord[]>([]);
  const [skippedCount, setSkippedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [importStats, setImportStats] = useState<ImportStats | null>(null);
  const [detailType, setDetailType] = useState<
    "added" | "updated" | "linked" | null
  >(null);
  const [pathHelpOpen, setPathHelpOpen] = useState(true);
  const duplicates = useMemo(() => findDuplicates(songs), [songs]);

  const pathsToDelete = useMemo(() => {
    return duplicates.flatMap((group) =>
      group.entries
        .filter((e) => !e.isBest && e.directory)
        .map((e) => e.directory),
    );
  }, [duplicates]);

  const sameTitleGroups = useMemo(() => findSameTitleGroups(songs), [songs]);
  // Songs (by index) unticked to stay in the library; tied to the loaded cache,
  // so loading another one starts with everything ticked again
  const [sameTitleKept, setSameTitleKept] = useState<{
    songs: InstalledSongRecord[];
    indices: Set<number>;
  }>({ songs: [], indices: new Set() });
  const keptIndices =
    sameTitleKept.songs === songs ? sameTitleKept.indices : null;
  const toggleSameTitleKept = (index: number, keep: boolean) => {
    const next = new Set(keptIndices ?? []);
    if (keep) next.add(index);
    else next.delete(index);
    setSameTitleKept({ songs, indices: next });
  };
  const sameTitlePaths = useMemo(
    () =>
      sameTitleGroups.flatMap((g) =>
        g.artists.flatMap((a) =>
          a.songs
            .filter(({ index }) => !keptIndices?.has(index))
            .map(({ song }) => song.location)
            .filter(Boolean),
        ),
      ),
    [sameTitleGroups, keptIndices],
  );

  const lowInstrumentSongs = useMemo(() => {
    return songs
      .map((song, index) => ({
        song,
        index,
        directory: song.location,
        instrumentCount: countInstruments(song),
      }))
      .filter((s) => s.instrumentCount < 4);
  }, [songs]);

  const lowInstrumentPaths = useMemo(
    () => lowInstrumentSongs.map((e) => e.directory).filter(Boolean),
    [lowInstrumentSongs],
  );

  // Local installations state — fetched lazily when songs are loaded
  const [installations, setInstallations] = useState<Installation[]>([]);
  const [installationsLoaded, setInstallationsLoaded] = useState(false);

  const fetchInstallations = React.useCallback(async () => {
    try {
      const response = await fetch("/api/installations");
      if (response.ok) {
        const data = await response.json();
        setInstallations(data.installations || []);
      }
    } catch (err) {
      console.error("Failed to fetch installations:", err);
    } finally {
      setInstallationsLoaded(true);
    }
  }, []);

  const [selectedInstallationId, setSelectedInstallationId] =
    useState<string>("");
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [newInstallationName, setNewInstallationName] = useState("");
  const [newInstallationPath, setNewInstallationPath] = useState("");

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setError(null);
      setSongs([]);
      setSkippedCount(0);
      setImportStats(null);
      // Automatically start deserialization after file selection
      handleDeserialize(file);
    }
  };

  const handleDeserialize = async (file?: File) => {
    const fileToProcess = file || selectedFile;
    if (!fileToProcess) {
      toast.error(t("cacheDeserializer.noFileSelected"));
      return;
    }

    setIsLoading(true);
    setError(null);
    setSongs([]);
    setSkippedCount(0);
    setImportStats(null);

    try {
      const cache = await readYargCache(fileToProcess);
      setSongs(cache.songs);
      setSkippedCount(cache.skipped);
      setPathHelpOpen(false);
      toast.success(
        t("cacheDeserializer.successLoaded", { count: cache.songs.length }),
      );
      if (cache.skipped > 0) {
        toast.warning(
          t("cacheDeserializer.skippedEntries", { count: cache.skipped }),
        );
      }
      // Fetch installations lazily now that songs are loaded
      if (!installationsLoaded) {
        fetchInstallations();
      }
    } catch (err) {
      const errorMessage =
        err instanceof CacheReadError && err.kind === "unsupported_version"
          ? t("cacheDeserializer.unsupportedVersion", {
              found: err.found ?? "",
              expected: err.expected ?? "",
            })
          : err instanceof CacheReadError
            ? t("cacheDeserializer.corruptCache")
            : err instanceof Error
            ? err.message
            : t("cacheDeserializer.failedToDeserialize");
      setError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveToDatabase = async () => {
    if (songs.length === 0) {
      toast.error(t("cacheDeserializer.noSongsToSave"));
      return;
    }

    // Validate installation selection
    if (!isCreatingNew && !selectedInstallationId) {
      toast.error(t("cacheDeserializer.selectInstallationError"));
      return;
    }

    if (isCreatingNew && !newInstallationName.trim()) {
      toast.error(t("cacheDeserializer.enterInstallationNameError"));
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      // Serialize songs for API transport
      const serializedSongs = songs.map(serializeInstalledSong);

      // Prepare installation info
      const installation = isCreatingNew
        ? {
            name: newInstallationName.trim(),
            path: newInstallationPath.trim() || undefined,
          }
        : {
            id: selectedInstallationId,
            name:
              installations.find((i) => i.id === selectedInstallationId)
                ?.name || "",
          };

      const response = await fetch("/api/installed-songs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          installation,
          songs: serializedSongs,
        }),
      });

      const result: ImportInstalledSongsResponse = await response.json();

      if (result.success && result.stats) {
        setImportStats(result.stats);
        toast.success(
          t("cacheDeserializer.successImported", {
            added: result.stats.added,
            updated: result.stats.updated,
            linked: result.stats.linked,
          }),
        );

        // Refresh installations list if we created a new one
        if (isCreatingNew) {
          await fetchInstallations();
          setIsCreatingNew(false);
          setNewInstallationName("");
          setNewInstallationPath("");
        }
      } else {
        throw new Error(result.error || t("cacheDeserializer.failedToSave"));
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : t("cacheDeserializer.failedToSave");
      setError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="w-full">
      <CardContent className="space-y-4 pt-6">
        {/* Path Help — inline, collapses after deserialization */}
        <Collapsible open={pathHelpOpen} onOpenChange={setPathHelpOpen}>
          <CollapsibleTrigger className="w-full flex items-center gap-2 text-left group cursor-pointer select-none">
            <ChevronRight className="h-4 w-4 transition-transform duration-200 group-data-[state=open]:rotate-90 text-muted-foreground shrink-0" />
            <span className="text-sm font-semibold">
              {t("cacheDeserializer.songcacheDialog.title")}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent>
        <div className="space-y-3 text-sm border rounded-lg p-4 bg-muted/30 mt-2">
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <Image src="/operational-systems/windows.svg" alt="Windows" className="h-4 w-4" width={16} height={16} />
              <p className="font-semibold">{t("cacheDeserializer.songcacheDialog.windows")}</p>
            </div>
            <code className="block bg-muted rounded px-3 py-2 text-xs break-all">
              C:\Users\&lt;{t("cacheDeserializer.songcacheDialog.yourUsername")}&gt;\AppData\LocalLow\YARC\YARG\release\songcache.bin
            </code>
            <p className="text-muted-foreground text-xs py-1">
              {t("cacheDeserializer.songcacheDialog.quickAccess")}{" "}
              <kbd className="rounded border px-1 text-xs font-mono bg-muted">Win</kbd>{" "}+{" "}
              <kbd className="rounded border px-1 text-xs font-mono bg-muted">R</kbd>{" "}
              {t("cacheDeserializer.songcacheDialog.andPaste")}
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-muted rounded px-3 py-2 text-xs break-all">
                %userprofile%\AppData\LocalLow\YARC\YARG\release\songcache.bin
              </code>
              <Button type="button" variant="outline" size="icon" className="shrink-0" aria-label={t("a11y.copyPath")}
                onClick={() => { navigator.clipboard.writeText("%userprofile%\\AppData\\LocalLow\\YARC\\YARG\\release\\songcache.bin"); toast.success(t("cacheDeserializer.songcacheDialog.copiedToClipboard")); }}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <Image src="/operational-systems/macos.svg" alt="MacOS" className="h-4 w-4" width={16} height={16} />
              <p className="font-semibold">{t("cacheDeserializer.songcacheDialog.macos")}</p>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-muted rounded px-3 py-2 text-xs break-all">
                ~/Library/Application Support/YARC/YARG/release/songcache.bin
              </code>
              <Button type="button" variant="outline" size="icon" className="shrink-0" aria-label={t("a11y.copyPath")}
                onClick={() => { navigator.clipboard.writeText("~/Library/Application Support/YARC/YARG/release/songcache.bin"); toast.success(t("cacheDeserializer.songcacheDialog.copiedToClipboard")); }}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-1">
              <Image src="/operational-systems/linux.svg" alt="Linux" className="h-4 w-4" width={16} height={16} />
              <p className="font-semibold">{t("cacheDeserializer.songcacheDialog.linux")}</p>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-muted rounded px-3 py-2 text-xs break-all">
                ~/.config/unity3d/YARC/YARG/release/songcache.bin
              </code>
              <Button type="button" variant="outline" size="icon" className="shrink-0" aria-label={t("a11y.copyPath")}
                onClick={() => { navigator.clipboard.writeText("~/.config/unity3d/YARC/YARG/release/songcache.bin"); toast.success(t("cacheDeserializer.songcacheDialog.copiedToClipboard")); }}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <p className="text-muted-foreground text-xs border-t pt-3">
            {t("cacheDeserializer.songcacheDialog.devBuildNote")}{" "}
            <code className="bg-muted rounded px-1">dev</code>{" "}
            {t("cacheDeserializer.songcacheDialog.insteadOf")}{" "}
            <code className="bg-muted rounded px-1">release</code>.
          </p>
        </div>
          </CollapsibleContent>
        </Collapsible>

        {/* File Input */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Button
              onClick={handleImportClick}
              disabled={isLoading || isSaving}
              className="flex-1"
            >
              {isLoading ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                  {t("cacheDeserializer.processing")}
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 mr-2" />
                  {t("cacheDeserializer.deserialize")}
                </>
              )}
            </Button>
          </div>
          {selectedFile && (
            <p className="text-sm text-muted-foreground">
              {t("cacheDeserializer.selectedWithSize", {
                name: selectedFile.name,
                size: (selectedFile.size / 1024 / 1024).toFixed(2),
              })}
            </p>
          )}
          <input
            ref={fileInputRef}
            id="cache-file"
            type="file"
            accept=".bin,.cache"
            onChange={handleFileSelect}
            className="hidden"
          />
        </div>

        {/* Loading Progress */}
        {isLoading && (
          <div className="space-y-2">
            <Progress value={undefined} className="w-full" />
            <p className="text-sm text-muted-foreground">
              {t("cacheDeserializer.deserializing")}
            </p>
          </div>
        )}

        {/* Error Display */}
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* Success Display */}
        {songs.length > 0 && !error && (
          <Alert>
            <CheckCircle className="h-4 w-4" />
            <AlertDescription>
              {t("cacheDeserializer.successLoaded", { count: songs.length })}
              {skippedCount > 0 &&
                ` ${t("cacheDeserializer.skippedEntries", { count: skippedCount })}`}
            </AlertDescription>
          </Alert>
        )}

        {/* Duplicates Section */}
        {duplicates.length > 0 && (
          <Collapsible defaultOpen>
            <div className="border rounded-lg bg-amber-500/5 border-amber-500/20">
              <CollapsibleTrigger className="w-full flex items-center gap-2 p-4 text-left group cursor-pointer">
                <ChevronRight className="h-5 w-5 transition-transform duration-200 group-data-[state=open]:rotate-90 text-amber-600 dark:text-amber-400 shrink-0" />
                <Copy className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-lg font-semibold text-amber-600 dark:text-amber-400 flex-1">
                  {t("cacheDeserializer.duplicates.title", {
                    count: duplicates.length,
                  })}
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-3 px-4 pb-4">
                  <p className="text-sm text-muted-foreground">
                    {t("cacheDeserializer.duplicates.description")}
                  </p>

                  <div className="space-y-1">
                    {duplicates.map((group, groupIdx) => (
                      <Collapsible key={groupIdx}>
                        <CollapsibleTrigger className="w-full flex items-center gap-2 font-medium text-sm bg-muted/50 p-2 rounded cursor-pointer hover:bg-muted/70 group text-left transition-colors">
                          <ChevronRight className="h-4 w-4 transition-transform duration-200 group-data-[state=open]:rotate-90 text-muted-foreground shrink-0" />
                          <span className="truncate flex-1">
                            {group.name} - {group.artist}
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            {group.entries.length}x
                          </span>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <div className="space-y-1 pl-6 pt-1 pb-2">
                            {group.entries.map((entry, entryIdx) => (
                              <div
                                key={entryIdx}
                                className={`flex items-start gap-2 text-xs p-2 rounded ${
                                  entry.isBest
                                    ? "bg-green-500/10 border border-green-500/20"
                                    : "bg-red-500/5 border border-red-500/10"
                                }`}
                              >
                                {entry.isBest ? (
                                  <Trophy className="h-3.5 w-3.5 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5 text-red-500 dark:text-red-400 shrink-0 mt-0.5" />
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`font-medium ${entry.isBest ? "text-green-700 dark:text-green-300" : "text-red-600 dark:text-red-400"}`}
                                    >
                                      {entry.isBest
                                        ? t("cacheDeserializer.duplicates.keep")
                                        : t(
                                            "cacheDeserializer.duplicates.delete",
                                          )}
                                    </span>
                                    <span className="text-muted-foreground">
                                      {t(
                                        "cacheDeserializer.duplicates.instrumentCount",
                                        { count: entry.instrumentCount },
                                      )}
                                    </span>
                                  </div>
                                  {entry.directory && (
                                    <p
                                      className="text-muted-foreground truncate mt-0.5"
                                      title={entry.directory}
                                    >
                                      {entry.directory}
                                    </p>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    ))}
                  </div>

                  {/* Copy all paths to delete */}
                  {pathsToDelete.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/10"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          [...pathsToDelete].sort().join("\n"),
                        );
                        toast.success(
                          t("cacheDeserializer.duplicates.copiedPaths", {
                            count: pathsToDelete.length,
                          }),
                        );
                      }}
                    >
                      <Copy className="h-4 w-4 mr-2" />
                      {t("cacheDeserializer.duplicates.copyPaths", {
                        count: pathsToDelete.length,
                      })}
                    </Button>
                  )}
                  {pathsToDelete.length > 0 && (
                    <MoveCommands
                      paths={pathsToDelete}
                      folderName="YARG Duplicates"
                    />
                  )}
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>
        )}

        {/* Same Title, Different Artists Section */}
        {sameTitleGroups.length > 0 && (
          <Collapsible defaultOpen>
            <div className="border rounded-lg bg-sky-500/5 border-sky-500/20">
              <CollapsibleTrigger className="w-full flex items-center gap-2 p-4 text-left group cursor-pointer">
                <ChevronRight className="h-5 w-5 transition-transform duration-200 group-data-[state=open]:rotate-90 text-sky-600 dark:text-sky-400 shrink-0" />
                <Users className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span className="text-lg font-semibold text-sky-600 dark:text-sky-400 flex-1">
                  {t("cacheDeserializer.sameTitle.title", {
                    count: sameTitleGroups.length,
                  })}
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-3 px-4 pb-4">
                  <p className="text-sm text-muted-foreground">
                    {t("cacheDeserializer.sameTitle.description")}
                  </p>

                  <div className="space-y-1">
                    {sameTitleGroups.map((group) => (
                      <Collapsible key={group.title}>
                        <CollapsibleTrigger className="w-full flex items-center gap-2 font-medium text-sm bg-muted/50 p-2 rounded cursor-pointer hover:bg-muted/70 group text-left transition-colors">
                          <ChevronRight className="h-4 w-4 transition-transform duration-200 group-data-[state=open]:rotate-90 text-muted-foreground shrink-0" />
                          <span className="truncate flex-1">
                            {group.title}
                            <span className="text-muted-foreground font-normal">
                              {" "}
                              ({group.artists.map((a) => a.artist).join(" / ")})
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            {t("cacheDeserializer.sameTitle.artistCount", {
                              count: group.artists.length,
                            })}
                          </span>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <div className="space-y-1 pl-6 pt-1 pb-2">
                            {group.artists.flatMap((artist) =>
                              artist.songs.map(({ song, index }) => (
                                <label
                                  key={index}
                                  className={`flex items-start gap-2 text-xs p-2 rounded border cursor-pointer ${
                                    keptIndices?.has(index)
                                      ? "bg-muted/30 border-transparent"
                                      : "bg-sky-500/5 border-sky-500/10"
                                  }`}
                                >
                                  <Checkbox
                                    className="mt-0.5"
                                    aria-label={t(
                                      "cacheDeserializer.sameTitle.select",
                                    )}
                                    checked={!keptIndices?.has(index)}
                                    onCheckedChange={(checked) =>
                                      toggleSameTitleKept(
                                        index,
                                        checked !== true,
                                      )
                                    }
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="font-medium truncate">
                                        {song.title} - {song.artist}
                                      </span>
                                      <span className="text-muted-foreground shrink-0">
                                        {[song.album, song.year]
                                          .filter(Boolean)
                                          .join(", ")}
                                      </span>
                                      <span className="text-muted-foreground shrink-0 ml-auto">
                                        {t(
                                          "cacheDeserializer.duplicates.instrumentCount",
                                          { count: countInstruments(song) },
                                        )}
                                      </span>
                                    </div>
                                    {song.location && (
                                      <p
                                        className="text-muted-foreground truncate mt-0.5"
                                        title={song.location}
                                      >
                                        {song.location}
                                      </p>
                                    )}
                                  </div>
                                </label>
                              )),
                            )}
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    ))}
                  </div>

                  <p className="text-xs text-muted-foreground">
                    {t("cacheDeserializer.sameTitle.selected", {
                      count: sameTitlePaths.length,
                    })}
                  </p>
                  {sameTitlePaths.length > 0 && (
                    <MoveCommands
                      paths={sameTitlePaths}
                      folderName="YARG Same Title"
                    />
                  )}
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>
        )}

        {/* Low Instrument Songs Section */}
        {lowInstrumentSongs.length > 0 && (
          <Collapsible defaultOpen>
            <div className="border rounded-lg bg-orange-500/5 border-orange-500/20">
              <CollapsibleTrigger className="w-full flex items-center gap-2 p-4 text-left group cursor-pointer">
                <ChevronRight className="h-5 w-5 transition-transform duration-200 group-data-[state=open]:rotate-90 text-orange-600 dark:text-orange-400 shrink-0" />
                <AlertCircle className="h-5 w-5 text-orange-600 dark:text-orange-400 shrink-0" />
                <span className="text-lg font-semibold text-orange-600 dark:text-orange-400 flex-1">
                  {t("cacheDeserializer.lowInstruments.title", {
                    count: lowInstrumentSongs.length,
                  })}
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-3 px-4 pb-4">
                  <p className="text-sm text-muted-foreground">
                    {t("cacheDeserializer.lowInstruments.description")}
                  </p>

                  <div className="border rounded-lg max-h-64 overflow-y-auto">
                    <div className="space-y-1 p-2">
                      {lowInstrumentSongs.map((entry) => (
                        <div
                          key={entry.index}
                          className="flex items-start gap-2 text-xs p-2 rounded bg-muted/50"
                        >
                          <span className="shrink-0 font-mono text-orange-600 dark:text-orange-400 mt-0.5">
                            {entry.instrumentCount}/5
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="font-medium truncate">
                              {entry.song.title} -{" "}
                              {entry.song.artist}
                            </p>
                            {entry.directory && (
                              <p
                                className="text-muted-foreground truncate"
                                title={entry.directory}
                              >
                                {entry.directory}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Copy paths */}
                  {lowInstrumentSongs.some((e) => e.directory) && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full text-orange-700 dark:text-orange-300 border-orange-500/30 hover:bg-orange-500/10"
                      onClick={() => {
                        const paths = lowInstrumentSongs
                          .filter((e) => e.directory)
                          .map((e) => e.directory)
                          .sort();
                        navigator.clipboard.writeText(paths.join("\n"));
                        toast.success(
                          t("cacheDeserializer.lowInstruments.copiedPaths", {
                            count: paths.length,
                          }),
                        );
                      }}
                    >
                      <Copy className="h-4 w-4 mr-2" />
                      {t("cacheDeserializer.lowInstruments.copyPaths", {
                        count: lowInstrumentSongs.filter((e) => e.directory)
                          .length,
                      })}
                    </Button>
                  )}
                  {lowInstrumentPaths.length > 0 && (
                    <MoveCommands
                      paths={lowInstrumentPaths}
                      folderName="YARG Few Instruments"
                    />
                  )}
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>
        )}

        {/* Installation Selection & Save Section */}
        {songs.length > 0 && !error && (
          <div className="space-y-4 p-4 border rounded-lg bg-muted/30">
            <h3 className="text-lg font-semibold flex items-center gap-2">
              <Database className="h-5 w-5" />
              {t("cacheDeserializer.saveToDatabase")}
            </h3>

            {/* Installation Selector */}
            <div className="space-y-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="installation">
                  {t("cacheDeserializer.installation")}
                </Label>
                <Select
                  value={isCreatingNew ? "new" : selectedInstallationId}
                  onValueChange={(value) => {
                    if (value === "new") {
                      setIsCreatingNew(true);
                      setSelectedInstallationId("");
                    } else {
                      setIsCreatingNew(false);
                      setSelectedInstallationId(value);
                    }
                  }}
                  disabled={isSaving}
                >
                  <SelectTrigger id="installation" className="w-full">
                    <SelectValue
                      placeholder={t("cacheDeserializer.selectInstallation")}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {installations.map((installation) => (
                      <SelectItem key={installation.id} value={installation.id}>
                        {installation.name}
                        {installation.path && (
                          <span className="text-muted-foreground ml-2 text-xs">
                            ({installation.path})
                          </span>
                        )}
                      </SelectItem>
                    ))}
                    <SelectItem value="new">
                      <span className="flex items-center gap-1">
                        <Plus className="h-3 w-3" />
                        {t("cacheDeserializer.createInstallation")}
                      </span>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* New Installation Fields */}
              {isCreatingNew && (
                <div className="space-y-3 pl-4 border-l-2 border-primary/30">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="new-name">
                      {t("cacheDeserializer.installationName")}
                    </Label>
                    <Input
                      id="new-name"
                      placeholder={t(
                        "cacheDeserializer.installationNamePlaceholder",
                      )}
                      value={newInstallationName}
                      onChange={(e) => setNewInstallationName(e.target.value)}
                      disabled={isSaving}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="new-path">
                      {t("cacheDeserializer.installationPath")}
                    </Label>
                    <Input
                      id="new-path"
                      placeholder={t(
                        "cacheDeserializer.installationPathPlaceholder",
                      )}
                      value={newInstallationPath}
                      onChange={(e) => setNewInstallationPath(e.target.value)}
                      disabled={isSaving}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Save Button */}
            <Button
              onClick={handleSaveToDatabase}
              disabled={isSaving || (!isCreatingNew && !selectedInstallationId)}
              className="w-full"
              variant="default"
            >
              {isSaving ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                  {t("cacheDeserializer.savingButton", { count: songs.length })}
                </>
              ) : (
                <>
                  <Database className="h-4 w-4 mr-2" />
                  {t("cacheDeserializer.saveButton", { count: songs.length })}
                </>
              )}
            </Button>

            {/* Import Stats */}
            {importStats && (
              <div className="grid grid-cols-3 gap-3 text-center">
                <div
                  onClick={() =>
                    importStats.details.added.length > 0 &&
                    setDetailType("added")
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (importStats.details.added.length > 0) {
                        setDetailType("added");
                      }
                    }
                  }}
                  role="button"
                  tabIndex={importStats.details.added.length > 0 ? 0 : -1}
                  className={`p-3 bg-green-500/10 rounded-lg ${importStats.details.added.length > 0 ? "cursor-pointer hover:opacity-80" : ""}`}
                >
                  <div className="text-2xl font-bold text-green-600">
                    {importStats.added}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {t("cacheDeserializer.stats.added")}
                  </div>
                </div>
                <div
                  onClick={() =>
                    importStats.details.updated.length > 0 &&
                    setDetailType("updated")
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (importStats.details.updated.length > 0) {
                        setDetailType("updated");
                      }
                    }
                  }}
                  role="button"
                  tabIndex={importStats.details.updated.length > 0 ? 0 : -1}
                  className={`p-3 bg-blue-500/10 rounded-lg ${importStats.details.updated.length > 0 ? "cursor-pointer hover:opacity-80" : ""}`}
                >
                  <div className="text-2xl font-bold text-blue-600">
                    {importStats.updated}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {t("cacheDeserializer.stats.updated")}
                  </div>
                </div>
                <div
                  onClick={() =>
                    importStats.details.linked.length > 0 &&
                    setDetailType("linked")
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (importStats.details.linked.length > 0) {
                        setDetailType("linked");
                      }
                    }
                  }}
                  role="button"
                  tabIndex={importStats.details.linked.length > 0 ? 0 : -1}
                  className={`p-3 bg-purple-500/10 rounded-lg ${importStats.details.linked.length > 0 ? "cursor-pointer hover:opacity-80" : ""}`}
                >
                  <div className="text-2xl font-bold text-purple-600">
                    {importStats.linked}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {t("cacheDeserializer.stats.linked")}
                  </div>
                </div>
              </div>
            )}

            {/* Details Dialog */}
            <Dialog
              open={!!detailType}
              onOpenChange={(open) => !open && setDetailType(null)}
            >
              <DialogContent className="max-w-md flex flex-col">
                <DialogHeader>
                  <DialogTitle className="capitalize">
                    {detailType && t(`cacheDeserializer.stats.${detailType}`)}
                  </DialogTitle>
                </DialogHeader>
                <div className="overflow-y-auto max-h-[calc(100dvh-14rem)] pr-2">
                  {detailType && importStats?.details[detailType]?.length ? (
                    <div className="space-y-1">
                      {importStats.details[detailType].map((song) => (
                        <div
                          key={`${song.title}-${song.artist}`}
                          className="text-[10px] text-muted-foreground truncate"
                          title={`${song.title} - ${song.artist}`}
                        >
                          {song.title} - {song.artist}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center text-sm text-muted-foreground p-4">
                      {t("provider.phases.noDetailsAvailable")}
                    </div>
                  )}
                </div>
              </DialogContent>
            </Dialog>
          </div>
        )}

        {/* Songs List */}
        {songs.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-lg font-semibold flex items-center gap-2">
              <Music className="h-5 w-5" />
              {t("cacheDeserializer.songsList", { count: songs.length })}
            </h3>
            <div className="border rounded-lg max-h-96 overflow-y-auto">
              <div className="grid grid-cols-1 gap-1 p-2">
                {songs.map((song, index) => (
                  <div
                    key={`${song.title || `Song ${index + 1}`}-${song.artist || "unknown"}-${index}`}
                    className="p-3 bg-muted/50 rounded-md hover:bg-muted transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium truncate">
                          {song.title || `Song ${index + 1}`}
                        </p>
                        <p className="text-sm text-muted-foreground truncate">
                          {song.artist ||
                            t("cacheDeserializer.unknownArtist")}
                        </p>
                      </div>
                      <div className="text-right text-xs text-muted-foreground ml-2">
                        {song.album && (
                          <p className="truncate max-w-32">
                            {song.album}
                          </p>
                        )}
                        {song.genre && (
                          <p className="truncate max-w-32">
                            {song.genre}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </CardContent>

    </Card>
  );
}
