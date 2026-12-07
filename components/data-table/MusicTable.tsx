"use client";

import { useState, useEffect, useLayoutEffect, useCallback, memo, useRef } from "react";
import {
  measureElement as measureVirtualElement,
  useWindowVirtualizer,
} from "@tanstack/react-virtual";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "@/hooks/use-translations";
import {
  canonicalSearchString,
  defaultSearchState,
  hasActiveFilters,
  parseSearchParams,
  serializeSearchState,
  type SearchState,
} from "@/lib/search-params";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  AlertTriangle,
  Download,
  Music,
  CheckCircle,
  X,
  ChevronDown,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from "@/components/ui/combobox";
import { useGenres } from "@/hooks/use-genres";
import { emitFavoriteChange, onFavoriteChange, requestToggleFavorite } from "@/lib/favorites";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import type { ProviderMusic, PaginatedResponse } from "@/types";
import { DifficultyMedal } from "@/components/ui/difficulty-medal";
import { InstrumentIcon } from "@/components/ui/instrument-icon";
import { AlbumImage } from "@/components/ui/album-image";
import {
  MultiSelect,
  MultiSelectContent,
  MultiSelectGroup,
  MultiSelectItem,
  MultiSelectTrigger,
  MultiSelectValue,
} from "@/components/ui/multi-select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import InstallationSelector, {
  useInstallation,
} from "@/components/installations/InstallationSelector";
import { useSession } from "@/lib/auth-client";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useUserLists } from "@/hooks/use-user-lists";
import { SongActions } from "@/components/data-table/SongActions";
import { AnimatePresence, motion } from "motion/react";

export interface SongSelectEvent {
  song: ProviderMusic;
  rect: { top: number; left: number; width: number; height: number };
}

interface MusicTableProps {
  onTotalChange: (total: number) => void;
  onSongSelect?: (event: SongSelectEvent) => void;
  externalFilter?: {
    artist?: string;
    genre?: string;
    album?: string;
    charter?: string;
  } | null;
  /** Fixed filters set by the page (not shown as table filters), e.g. /explore's decade or list. */
  scope?: { decade?: number; listId?: string; origin?: "br" };
}

const INSTRUMENTS = ["guitar", "bass", "drums", "vocals", "keys"] as const;
const FILTER_INSTRUMENTS = [...INSTRUMENTS, "harmony"] as const;
const LIMIT = 20;

// Hoist IntersectionObserver options to avoid object re-creation every render
const INTERSECTION_OBSERVER_OPTIONS = { rootMargin: "1000px", threshold: 0.1 };

// Extracted memoized sort icon — avoids unmount/remount when sortBy/sortOrder change
const SortIcon = memo(function SortIcon({
  column,
  sortBy,
  sortOrder,
}: {
  column: string;
  sortBy: string;
  sortOrder: "asc" | "desc";
}) {
  if (sortBy !== column)
    return <ArrowUpDown className="ml-2 h-4 w-4 opacity-50" />;
  return sortOrder === "asc" ? (
    <ArrowUp className="ml-2 h-4 w-4" />
  ) : (
    <ArrowDown className="ml-2 h-4 w-4" />
  );
});

// Hoist static JSX to prevent recreation on every render
const LoadingSkeleton = () =>
  Array.from({ length: 20 }).map((_, i) => (
    <TableRow key={i}>
      <TableCell className="hidden sm:table-cell">
        <Skeleton className="h-8 w-8 sm:h-12 sm:w-12 rounded" />
      </TableCell>
      <TableCell>
        <div className="flex items-start gap-2 sm:gap-3">
          <div className="h-8 w-8 rounded shrink-0 sm:hidden">
            <Skeleton className="h-full w-full rounded" />
          </div>
          <div className="min-w-0 flex-1">
            <Skeleton className="h-4 w-20 sm:w-32 mb-1" />
            <Skeleton className="h-3 w-16 sm:w-24 sm:hidden" />
          </div>
        </div>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <Skeleton className="h-4 w-16 sm:w-24" />
      </TableCell>
      <TableCell className="hidden md:table-cell">
        <Skeleton className="h-4 w-16 sm:w-24" />
      </TableCell>
      <TableCell className="hidden lg:table-cell">
        <Skeleton className="h-6 w-20 sm:w-32" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-8 w-16 sm:w-24" />
      </TableCell>
    </TableRow>
  ));

interface MusicRowProps {
  music: ProviderMusic;
  isAuthenticated: boolean;
  toggleFavorite: (songId: string) => Promise<boolean>;
  lists: Array<{ id: string; name: string }>;
  onAddToList: (listId: string, songId: string) => Promise<unknown>;
  onSongSelect?: (event: SongSelectEvent) => void;
  animationDelay?: number;
  /** Set when the list is virtualized so the virtualizer can measure the row */
  virtualIndex?: number;
  measureRef?: (el: HTMLTableRowElement | null) => void;
}

/** Height of a mobile row (cover, title and artist), measured; refined at runtime */
const MOBILE_ROW_ESTIMATE = 49;

const MusicRow = memo(
  function MusicRow({
    music,
    isAuthenticated,
    toggleFavorite,
    lists,
    onAddToList,
    onSongSelect,
    animationDelay,
    virtualIndex,
    measureRef,
  }: MusicRowProps) {
    const { t } = useTranslations();
    const reduceMotion = usePrefersReducedMotion();
    const selectSong = (row: HTMLElement) => {
      const rect = row.getBoundingClientRect();
      onSongSelect?.({ song: music, rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height } });
    };
    return (
      <TableRow
        className={`group/row cursor-pointer row-pop transition-[background-color,box-shadow,transform] duration-200 hover:bg-primary/4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${music.installed ? "bg-green-500/5 hover:bg-green-500/10" : ""}`}
        tabIndex={0}
        aria-label={t("a11y.songRow", { name: music.name, artist: music.artist })}
        onClick={(e) => selectSong(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          // Keys pressed on inner buttons/links/inputs belong to them
          if (e.target !== e.currentTarget) return;
          e.preventDefault(); // keep Space from scrolling the page
          selectSong(e.currentTarget);
        }}
        data-index={virtualIndex}
        ref={(el) => {
          measureRef?.(el);
          if (el && animationDelay !== undefined && !reduceMotion) {
            el.style.opacity = "0";
            el.style.animation = `fade-slide-up 0.3s ease-out ${animationDelay}ms forwards`;
            el.addEventListener("animationend", () => {
              el.style.animation = "";
              el.style.opacity = "";
            }, { once: true });
          }
        }}
      >
        <TableCell className="hidden sm:table-cell">
          <div className="relative h-8 w-8 sm:h-12 sm:w-12 rounded transition-transform duration-200 group-hover/row:scale-110">
            {music.coverUrl ? (
              <AlbumImage
                src={music.coverUrl}
                alt={music.name}
                size={48}
                responsiveSize={48}
              />
            ) : (
              <div className="h-8 w-8 sm:h-12 sm:w-12 rounded bg-muted flex items-center justify-center">
                <Music className="h-4 w-4 sm:h-6 sm:w-6 text-muted-foreground" />
              </div>
            )}
          </div>
        </TableCell>
        <TableCell className="font-medium">
          <div className="flex items-start gap-2 sm:gap-3">
            <div className="relative h-8 w-8 rounded shrink-0 sm:hidden transition-transform duration-200 group-hover/row:scale-110">
              {music.coverUrl ? (
                <AlbumImage src={music.coverUrl} alt={music.name} size={32} />
              ) : (
                <div className="h-8 w-8 rounded bg-muted flex items-center justify-center">
                  <Music className="h-4 w-4 text-muted-foreground" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div
                title={music.name}
                className={`max-w-25 sm:max-w-50 truncate text-xs sm:text-sm flex items-center gap-1 transition-colors duration-200 group-hover/row:text-primary ${music.installed ? "text-green-600 dark:text-green-400 font-medium" : ""}`}
              >
                {music.installed && (
                  <CheckCircle className="h-3 w-3 shrink-0" />
                )}
                {music.name}
              </div>
              <div
                title={music.artist}
                className={`max-w-25 sm:max-w-50 truncate text-xs sm:text-sm sm:hidden ${music.installed ? "text-green-600/80 dark:text-green-400/80" : "text-muted-foreground"}`}
              >
                {music.artist}
              </div>
            </div>
          </div>
        </TableCell>
        <TableCell
          title={music.artist}
          className={`max-w-15 sm:max-w-37.5 truncate text-xs sm:text-sm hidden sm:table-cell ${music.installed ? "text-green-600 dark:text-green-400" : ""}`}
        >
          {music.artist}
        </TableCell>
        <TableCell
          title={music.album ?? undefined}
          className={`hidden md:table-cell max-w-15 sm:max-w-37.5 truncate text-xs sm:text-sm ${music.installed ? "text-green-600/80 dark:text-green-400/80" : ""}`}
        >
          {music.album}
        </TableCell>
        <TableCell className="hidden lg:table-cell">
          <div className="flex gap-1 sm:gap-2">
            {INSTRUMENTS.map((inst: string) => {
              const diff =
                music.instruments[inst as keyof typeof music.instruments];
              if (diff === null) return null;
              const iconName =
                inst === "vocals" && music.vocalParts && music.vocalParts > 1
                  ? music.vocalParts >= 3 ? "harmony_3" : "harmony_2"
                  : inst;
              const label =
                inst === "vocals" && music.vocalParts && music.vocalParts > 1
                  ? "Harmony"
                  : inst.charAt(0).toUpperCase() + inst.slice(1);
              return (
                <div
                  key={inst}
                  className="flex items-center gap-1"
                  title={inst}
                >
                  <Tooltip>
                    <TooltipTrigger>
                      <DifficultyMedal
                        level={diff}
                        size="sm"
                        icon={<InstrumentIcon instrument={iconName} />}
                      />
                    </TooltipTrigger>
                    <TooltipContent>
                      {label} ({diff} / 7)
                    </TooltipContent>
                  </Tooltip>
                </div>
              );
            })}
          </div>
        </TableCell>
        <TableCell>
          <div className="flex items-center gap-0.5">
            {isAuthenticated && music.id && (
              <SongActions
                songId={music.id}
                isFavorited={!!music.favorited}
                onToggleFavorite={toggleFavorite}
                lists={lists}
                onAddToList={onAddToList}
              />
            )}
            {music.downloadUrls?.length ? (
              <Button
                variant="ghost"
                size="icon"
                asChild
                className="h-8 w-8 sm:h-10 sm:w-10"
                aria-label={t("a11y.downloadSong")}
              >
                <a
                  href={music.downloadUrls[0].url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download className="h-3 w-3 sm:h-4 sm:w-4" />
                </a>
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                disabled
                className="h-8 w-8 sm:h-10 sm:w-10"
                aria-label={t("a11y.downloadUnavailable")}
              >
                <Download className="h-3 w-3 sm:h-4 sm:w-4" />
              </Button>
            )}
          </div>
        </TableCell>
      </TableRow>
    );
  },
  (prev, next) =>
    prev.music.id === next.music.id &&
    prev.virtualIndex === next.virtualIndex &&
    prev.music.installed === next.music.installed &&
    prev.music.favorited === next.music.favorited &&
    prev.isAuthenticated === next.isAuthenticated &&
    prev.lists === next.lists,
);

interface ExpandableContentProps {
  artist: string;
  albumFilter: string;
  charter: string;
  onClearArtist: () => void;
  onClearAlbum: () => void;
  onClearCharter: () => void;
  showOnlyInstalled: boolean;
  onShowOnlyInstalledChange: (v: boolean) => void;
  selectedInstallationId: string | null | undefined;
  source: string;
  onSourceChange: (v: string) => void;
}

function ExpandableContent({
  artist,
  albumFilter,
  charter,
  onClearArtist,
  onClearAlbum,
  onClearCharter,
  showOnlyInstalled,
  onShowOnlyInstalledChange,
  selectedInstallationId,
  source,
  onSourceChange,
}: ExpandableContentProps) {
  const { t } = useTranslations();
  return (
    <div className="space-y-3 pt-1">
      {/* Active exact-match filter badges */}
      <AnimatePresence>
        {(artist || albumFilter || charter) && (
          <motion.div
            className="flex flex-wrap gap-1.5"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
          >
            <AnimatePresence>
              {artist && (
                <motion.span
                  key="artist"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  transition={{ duration: 0.2 }}
                >
                  <Badge variant="secondary" className="text-xs gap-1 pr-1 active-filter-badge">
                    {artist}
                    <button onClick={onClearArtist} className="ml-1 hover:opacity-70" aria-label={t("a11y.clearArtistFilter")}>
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                </motion.span>
              )}
              {albumFilter && (
                <motion.span
                  key="album"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  transition={{ duration: 0.2 }}
                >
                  <Badge variant="secondary" className="text-xs gap-1 pr-1 active-filter-badge">
                    {albumFilter}
                    <button onClick={onClearAlbum} className="ml-1 hover:opacity-70" aria-label={t("a11y.clearAlbumFilter")}>
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                </motion.span>
              )}
              {charter && (
                <motion.span
                  key="charter"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  transition={{ duration: 0.2 }}
                >
                  <Badge variant="secondary" className="text-xs gap-1 pr-1 active-filter-badge">
                    {charter}
                    <button onClick={onClearCharter} className="ml-1 hover:opacity-70" aria-label={t("a11y.clearCharterFilter")}>
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                </motion.span>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Source & Installation section */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2 border-t border-border/20">
        <Select
          value={source || "all"}
          onValueChange={(v) => onSourceChange(v === "all" ? "" : v)}
        >
          <SelectTrigger
            className={`w-full sm:w-40 h-9 shrink-0 ${source ? "active-filter" : ""}`}
            aria-label={t("table.source")}
          >
            <SelectValue placeholder={t("table.allSources")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("table.allSources")}</SelectItem>
            <SelectItem value="enchor">Enchor.us</SelectItem>
            <SelectItem value="rhythmverse">Rhythmverse</SelectItem>
          </SelectContent>
        </Select>

        <div className="hidden sm:block w-[1px] h-4 bg-border/50 mx-1"></div>

        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {t("table.showInstalled")}
        </span>
        <InstallationSelector compact />
        {selectedInstallationId && (
          <>
            <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
              <CheckCircle className="h-3 w-3" />
              {t("table.installedHighlighted")}
            </span>
            <label className="flex items-center gap-2 ml-auto cursor-pointer">
              <Checkbox
                checked={showOnlyInstalled}
                onCheckedChange={(checked) => onShowOnlyInstalledChange(checked === true)}
              />
              <span className="text-sm font-medium leading-none">
                {t("table.showOnlyInstalled")}
              </span>
            </label>
          </>
        )}
      </div>
    </div>
  );
}

export default function MusicTable({
  onTotalChange,
  onSongSelect,
  externalFilter,
  scope,
}: MusicTableProps) {
  const scopeDecade = scope?.decade;
  const scopeListId = scope?.listId;
  const scopeOrigin = scope?.origin;
  const { t } = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // Initial search/filter state comes from the URL (validated by parseSearchParams)
  const [initial] = useState(() => parseSearchParams(searchParams));
  const [data, setData] = useState<ProviderMusic[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState(initial.query);
  const [debouncedQuery, setDebouncedQuery] = useState(initial.query);
  const [sortBy, setSortBy] = useState<string>(initial.sortBy);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">(initial.sortOrder);
  const [source, setSource] = useState<string>(initial.source);
  const [genre, setGenre] = useState<string>(initial.genre);
  const [instruments, setInstruments] = useState<string[]>(initial.instruments);
  const [artist, setArtist] = useState<string>(initial.artist);
  const [albumFilter, setAlbumFilter] = useState<string>(initial.album);
  const [charter, setCharter] = useState<string>(initial.charter);
  const [showOnlyInstalled, setShowOnlyInstalled] = useState<boolean>(
    initial.installed,
  );
  const [showFilters, setShowFilters] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const isMounted = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const batchStartIndex = useRef(0);

  const isTabletOrAbove = useMediaQuery("(min-width: 640px)");

  // Only the mobile list is virtualized (keeps the DOM small on iOS Safari)
  const virtualize = !isTabletOrAbove;
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const animatedIds = useRef(new Set<string>());
  // Size of the last measured mobile row: the estimate for rows not measured yet
  const rowSize = useRef(MOBILE_ROW_ESTIMATE);

  // Get selected installation from context
  const { selectedInstallationId } = useInstallation();

  // Auth and lists
  const { data: session } = useSession();
  const isAuthenticated = !!session?.user;
  const { nonFavoriteLists, addSongToList } = useUserLists(isAuthenticated);

  // Genre combobox data
  // Genre combobox data: inside a list, only the genres its songs have
  const { genres: genreOptions } = useGenres(scopeListId);

  // Track the sort the user had before we auto-switched to relevance
  const sortBeforeQueryRef = useRef<{
    sortBy: string;
    sortOrder: "asc" | "desc";
  } | null>(null);

  // Ref to read current sort without adding to effect deps
  const sortRef = useRef({ sortBy, sortOrder });
  useEffect(() => {
    sortRef.current = { sortBy, sortOrder };
  }, [sortBy, sortOrder]);

  // Simple debounce — only updates debouncedQuery
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // React to debouncedQuery changes: reset pagination + auto-switch sort
  const prevDebouncedQueryRef = useRef(debouncedQuery);
  useEffect(() => {
    const prev = prevDebouncedQueryRef.current;
    prevDebouncedQueryRef.current = debouncedQuery;
    if (prev === debouncedQuery) return;

    setData([]);
    setNextCursor(null);
    setHasMore(true);

    const hadQuery = !!prev;
    const hasQuery = !!debouncedQuery;

    if (!hadQuery && hasQuery) {
      sortBeforeQueryRef.current = { ...sortRef.current };
      setSortBy("relevance");
      setSortOrder("desc");
    } else if (hadQuery && !hasQuery) {
      if (sortBeforeQueryRef.current) {
        setSortBy(sortBeforeQueryRef.current.sortBy);
        setSortOrder(sortBeforeQueryRef.current.sortOrder as "asc" | "desc");
        sortBeforeQueryRef.current = null;
      } else {
        setSortBy("createdAt");
        setSortOrder("desc");
      }
    }
  }, [debouncedQuery]);

  // --- URL <-> state sync -------------------------------------------------
  // State is the working copy; the URL mirrors it (debounced query only, router.replace
  // so no history entry per keystroke). `pendingWritesRef` holds what we wrote and have
  // not seen come back yet, so our own echoes are not mistaken for Back/Forward.
  const lastSyncedRef = useRef(canonicalSearchString(initial));
  const pendingWritesRef = useRef<string[]>([]);

  const applySearchState = useCallback((s: SearchState) => {
    // Pre-set so the debounced-query effect does not run its auto sort switch on top
    prevDebouncedQueryRef.current = s.query;
    sortBeforeQueryRef.current = null;
    setQuery(s.query);
    setDebouncedQuery(s.query);
    setSortBy(s.sortBy);
    setSortOrder(s.sortOrder);
    setSource(s.source);
    setGenre(s.genre);
    setInstruments(s.instruments);
    setArtist(s.artist);
    setAlbumFilter(s.album);
    setCharter(s.charter);
    setShowOnlyInstalled(s.installed);
    setData([]);
    setNextCursor(null);
    setHasMore(true);
  }, []);

  // URL changed from outside (Back/Forward, link): update the state
  useEffect(() => {
    const canon = canonicalSearchString(parseSearchParams(searchParams));
    const idx = pendingWritesRef.current.indexOf(canon);
    if (idx >= 0) {
      pendingWritesRef.current.splice(0, idx + 1);
      return;
    }
    if (canon === lastSyncedRef.current) return;
    pendingWritesRef.current = [];
    lastSyncedRef.current = canon;
    applySearchState(parseSearchParams(searchParams));
  }, [searchParams, applySearchState]);

  // State changed: mirror it into the URL
  useEffect(() => {
    const state: SearchState = {
      query: debouncedQuery,
      genre,
      source,
      instruments,
      artist,
      album: albumFilter,
      charter,
      sortBy: sortBy as SearchState["sortBy"],
      sortOrder,
      installed: showOnlyInstalled,
    };
    const canon = canonicalSearchString(state);
    if (canon === lastSyncedRef.current) return;
    lastSyncedRef.current = canon;
    pendingWritesRef.current.push(canon);
    const qs = serializeSearchState(state, searchParams.toString());
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    // searchParams is read for the unrelated params only; its changes are handled above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    debouncedQuery,
    genre,
    source,
    instruments,
    artist,
    albumFilter,
    charter,
    sortBy,
    sortOrder,
    showOnlyInstalled,
    pathname,
    router,
  ]);

  const clearAllFilters = useCallback(() => {
    applySearchState(defaultSearchState());
  }, [applySearchState]);

  const fetchData = useCallback(
    async (isLoadMore = false, cursor?: string | null) => {
      if (isLoadMore) {
        setLoadingMore(true);
        setLoadMoreError(false);
      } else {
        setLoading(true);
        setLoadError(false);
        setLoadMoreError(false);
      }

      // Cancel any in-flight request (only for fresh fetches, not load-more)
      if (!isLoadMore) {
        abortRef.current?.abort();
        abortRef.current = new AbortController();
      }
      const signal = !isLoadMore ? abortRef.current!.signal : undefined;

      try {
        const params = new URLSearchParams({
          limit: LIMIT.toString(),
          sortBy,
          sortOrder,
        });

        if (debouncedQuery) params.set("query", debouncedQuery);
        if (genre) params.set("genre", genre);
        if (source) params.set("source", source);
        if (instruments.length > 0)
          params.set("instruments", instruments.join(","));
        if (selectedInstallationId)
          params.set("installationId", selectedInstallationId);
        if (showOnlyInstalled && selectedInstallationId)
          params.set("installed", "true");
        if (artist) params.set("artist", artist);
        if (albumFilter) params.set("album", albumFilter);
        if (charter) params.set("charter", charter);
        if (scopeDecade !== undefined) params.set("decade", String(scopeDecade));
        if (scopeListId) params.set("list", scopeListId);
        if (scopeOrigin) params.set("origin", scopeOrigin);

        if (isLoadMore && cursor) {
          params.set("cursor", cursor);
        }

        const response = await fetch(`/api/music?${params}`, { signal });
        if (response.ok) {
          const result: PaginatedResponse<ProviderMusic> =
            await response.json();
          if (isMounted.current) {
            if (isLoadMore) {
              // Append data for infinite scroll
              setData((prev) => {
                batchStartIndex.current = prev.length;
                return [...prev, ...result.data];
              });
              setNextCursor(result.nextCursor);
              setHasMore(result.hasMore);
            } else {
              // Replace data for initial load
              batchStartIndex.current = 0;
              setData(result.data);
              setNextCursor(result.nextCursor);
              setHasMore(result.hasMore);
            }
            setTotal(result.total);
          }
        } else {
          console.error(
            "API response not ok:",
            response.status,
            response.statusText,
          );
          if (isMounted.current) {
            if (isLoadMore) setLoadMoreError(true);
            else setLoadError(true);
          }
        }
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        console.error("Error fetching music:", error);
        if (isMounted.current) {
          if (isLoadMore) setLoadMoreError(true);
          else setLoadError(true);
        }
      } finally {
        if (isMounted.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      sortBy,
      sortOrder,
      debouncedQuery,
      genre,
      source,
      instruments,
      selectedInstallationId,
      showOnlyInstalled,
      artist,
      albumFilter,
      charter,
      scopeDecade,
      scopeListId,
      scopeOrigin,
    ],
  );

  useEffect(() => {
    isMounted.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch effect; the loading flag is set synchronously on purpose
    fetchData();
    return () => {
      isMounted.current = false;
    };
  }, [fetchData]);

  // Notify parent when total changes
  useEffect(() => {
    onTotalChange(total);
  }, [total, onTotalChange]);

  // Optimistic favorite toggle - updates local data and calls API
  const toggleFavorite = useCallback(async (songId: string) => {
    // Optimistic update
    setData((prev) =>
      prev.map((m) =>
        m.id === songId ? { ...m, favorited: !m.favorited } : m,
      ),
    );

    try {
      const isFavorited = await requestToggleFavorite(songId);
      // Sync with server response (the listener below applies it here and in the song detail)
      emitFavoriteChange({ songId, isFavorited });
      return isFavorited;
    } catch {
      // Revert optimistic update
      setData((prev) =>
        prev.map((m) =>
          m.id === songId ? { ...m, favorited: !m.favorited } : m,
        ),
      );
      throw new Error("Failed to toggle favorite");
    }
  }, []);

  // A favorite toggled elsewhere (the song detail card) updates the row too
  useEffect(
    () =>
      onFavoriteChange(({ songId, isFavorited }) =>
        setData((prev) =>
          prev.some((m) => m.id === songId && !!m.favorited !== isFavorited)
            ? prev.map((m) => (m.id === songId ? { ...m, favorited: isFavorited } : m))
            : prev,
        ),
      ),
    [],
  );

  const handleSort = (column: string) => {
    // User is explicitly choosing a sort, clear the auto-switch ref
    sortBeforeQueryRef.current = null;

    if (sortBy === column) {
      if (sortOrder === "asc") {
        setSortOrder("desc");
      } else {
        // Third click: reset to relevance if there's an active query, otherwise createdAt
        if (debouncedQuery) {
          setSortBy("relevance");
        } else {
          setSortBy("createdAt");
        }
        setSortOrder("desc");
      }
    } else {
      setSortBy(column);
      setSortOrder("asc");
    }
    // Reset data and cursor when sorting changes
    setData([]);
    setNextCursor(null);
    setHasMore(true);
  };

  const loadMore = useCallback(() => {
    if (hasMore && !loadingMore && !loading && nextCursor) {
      fetchData(true, nextCursor);
    }
  }, [hasMore, loadingMore, loading, fetchData, nextCursor]);

  // Reset data when filters change
  const handleFilterChange = useCallback(() => {
    setData([]);
    setNextCursor(null);
    setHasMore(true);
  }, []);

  // Apply external filters (e.g. from SongDetail click-to-filter)
  const prevExternalFilterRef = useRef<typeof externalFilter>(null);
  useEffect(() => {
    if (!externalFilter) return;
    const prev = prevExternalFilterRef.current;
    // Skip if identical filter values — avoids wiping data when clicking the same filter twice
    if (
      prev &&
      prev.artist === externalFilter.artist &&
      prev.album === externalFilter.album &&
      prev.genre === externalFilter.genre &&
      prev.charter === externalFilter.charter
    )
      return;
    prevExternalFilterRef.current = externalFilter;
    setQuery("");
    setDebouncedQuery("");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- applies the external filter once per change (guarded by prevExternalFilterRef)
    if (externalFilter.genre !== undefined) setGenre(externalFilter.genre);
    if (externalFilter.artist !== undefined) setArtist(externalFilter.artist);
    if (externalFilter.album !== undefined)
      setAlbumFilter(externalFilter.album);
    if (externalFilter.charter !== undefined)
      setCharter(externalFilter.charter);
    handleFilterChange();
  }, [externalFilter, handleFilterChange]);

  // Rows animate in once; virtualized rows that remount must not replay it
  useEffect(() => {
    data.forEach((m) => m.id && animatedIds.current.add(m.id));
  }, [data]);

  const isEmpty = data.length === 0;
  useLayoutEffect(() => {
    if (!virtualize) return;
    const update = () => {
      if (tbodyRef.current)
        setScrollMargin(
          tbodyRef.current.getBoundingClientRect().top + window.scrollY,
        );
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [virtualize, loading, showFilters, isEmpty]);

  const virtualizer = useWindowVirtualizer({
    count: virtualize ? data.length : 0,
    // The virtualizer doesn't measure rows while the page scrolls; it measures
    // them when scrolling stops and shifts the scroll position by the
    // difference for every row above the fold. With a wrong estimate a fling
    // ends in a visible jump, so estimate with the size real rows have.
    estimateSize: () => rowSize.current,
    measureElement: (el, entry, instance) => {
      const size = measureVirtualElement(el, entry, instance);
      if (size > 0) rowSize.current = size;
      return size;
    },
    overscan: 8,
    scrollMargin,
    getItemKey: (i) => data[i]?.id ?? i,
  });
  const virtualItems = virtualize ? virtualizer.getVirtualItems() : [];
  const padTop =
    virtualItems.length > 0 ? virtualItems[0].start - scrollMargin : 0;
  const padBottom =
    virtualItems.length > 0
      ? virtualizer.getTotalSize() -
        (virtualItems[virtualItems.length - 1].end - scrollMargin)
      : 0;

  // Intersection Observer for infinite scroll
  useEffect(() => {
    // Only set up observer if we have data and more to load
    // loadMoreError: don't auto-retry in a loop; the user retries with the button
    if (!data.length || !hasMore || loading || loadingMore || loadMoreError)
      return;

    const observer = new IntersectionObserver((entries) => {
      const [entry] = entries;
      if (entry.isIntersecting && hasMore && !loadingMore && !loading) {
        loadMore();
      }
    }, INTERSECTION_OBSERVER_OPTIONS);

    const loadMoreTrigger = document.getElementById("load-more-trigger");
    if (loadMoreTrigger) {
      observer.observe(loadMoreTrigger);
    }

    return () => {
      if (loadMoreTrigger) {
        observer.unobserve(loadMoreTrigger);
      }
      observer.disconnect();
    };
  }, [loadMore, hasMore, loadingMore, loading, loadMoreError, data.length]);

  const hasActiveSearch = hasActiveFilters({
    ...defaultSearchState(),
    query: debouncedQuery,
    genre,
    source,
    instruments,
    artist,
    album: albumFilter,
    charter,
    installed: showOnlyInstalled,
  });

  const activeFilterCount = [
    !!debouncedQuery,
    instruments.length > 0,
    !!genre,
    !!source,
    !!artist,
    !!albumFilter,
    !!charter,
    !!selectedInstallationId,
  ].filter(Boolean).length;

  return (
    <div className="space-y-4">
      {/* Search and Filters — Toolbar */}
      <div className="rounded-xl bg-card/30 backdrop-blur-sm border border-border/30 p-3 space-y-3 shadow-[inset_0_1px_0_0_oklch(1_0_0/0.05)]">
        {/* Always-visible row: search + filters + expand toggle (sm+) */}
        <div className="flex flex-col lg:flex-row gap-2 lg:items-center">
          {/* Search input */}
          <div className="relative lg:flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={t("table.searchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={`pl-10 h-9 text-sm w-full ${query ? "active-filter" : ""}`}
            />
          </div>

          {/* Secondary filters + chevron (chevron hidden on mobile) */}
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <MultiSelect
              values={instruments}
              onValuesChange={(val) => {
                setInstruments(val);
                handleFilterChange();
              }}
            >
              <MultiSelectTrigger
                className={`h-9 w-full sm:flex-[2] lg:w-72 text-sm ${instruments.length > 0 ? "active-filter" : ""}`}
              >
                <MultiSelectValue placeholder={t("table.allInstruments")} />
              </MultiSelectTrigger>
              <MultiSelectContent>
                <MultiSelectGroup>
                  {FILTER_INSTRUMENTS.map((inst: string) => (
                    <MultiSelectItem
                      key={inst}
                      value={inst}
                      className="capitalize"
                      badgeLabel={
                        <InstrumentIcon
                          instrument={inst === "harmony" ? "harmony_3" : inst}
                          className="size-4 sm:size-5"
                        />
                      }
                    >
                      <div className="flex items-center gap-2">
                        <InstrumentIcon
                          instrument={inst === "harmony" ? "harmony_3" : inst}
                          className="size-4 sm:size-5"
                        />
                        <span className="text-sm">
                          {t(`table.instrumentsObj.${inst}`)}
                        </span>
                      </div>
                    </MultiSelectItem>
                  ))}
                </MultiSelectGroup>
              </MultiSelectContent>
            </MultiSelect>

            <Combobox
              value={genre || null}
              onValueChange={(val) => {
                setGenre(val ?? "");
                handleFilterChange();
              }}
              items={genreOptions.map((g) => g.name)}
            >
              <ComboboxInput
                placeholder={t("table.allGenres") || "All genres"}
                showClear={!!genre}
                className={`w-full sm:flex-1 lg:w-56 h-9 text-sm ${genre ? "active-filter" : ""}`}
              />
              <ComboboxContent>
                <ComboboxEmpty>{t("table.noGenresFound")}</ComboboxEmpty>
                <ComboboxList>
                  {(genre: string) => (
                    <ComboboxItem key={genre} value={genre}>
                      {genre}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>

            {/* Expand/collapse — hidden on mobile */}
            {isTabletOrAbove && (
              <div className="relative shrink-0">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowFilters((v) => !v)}
                  className="h-9 w-9"
                  aria-label={showFilters ? t("a11y.collapseFilters") : t("a11y.expandFilters")}
                  aria-expanded={showFilters}
                >
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-200 ${showFilters ? "rotate-180" : ""}`}
                  />
                </Button>
                {!showFilters && activeFilterCount > 0 && (
                  <span className="absolute -top-1 -right-1 z-10 pointer-events-none h-4 w-4 rounded-full bg-primary text-[10px] text-primary-foreground flex items-center justify-center font-medium">
                    {activeFilterCount}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Collapsible: badges + installation.
            On mobile: always visible. On sm+: toggled with animation. */}
        {isTabletOrAbove ? (
          <AnimatePresence initial={false}>
            {showFilters && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: "easeInOut" }}
                className="overflow-hidden"
              >
                <ExpandableContent
                  artist={artist}
                  albumFilter={albumFilter}
                  charter={charter}
                  onClearArtist={() => { setArtist(""); handleFilterChange(); }}
                  onClearAlbum={() => { setAlbumFilter(""); handleFilterChange(); }}
                  onClearCharter={() => { setCharter(""); handleFilterChange(); }}
                  showOnlyInstalled={showOnlyInstalled}
                  onShowOnlyInstalledChange={(v) => { setShowOnlyInstalled(v); handleFilterChange(); }}
                  selectedInstallationId={selectedInstallationId}
                  source={source}
                  onSourceChange={(v) => { setSource(v); handleFilterChange(); }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        ) : (
          <ExpandableContent
            artist={artist}
            albumFilter={albumFilter}
            charter={charter}
            onClearArtist={() => { setArtist(""); handleFilterChange(); }}
            onClearAlbum={() => { setAlbumFilter(""); handleFilterChange(); }}
            onClearCharter={() => { setCharter(""); handleFilterChange(); }}
            showOnlyInstalled={showOnlyInstalled}
            onShowOnlyInstalledChange={(v) => { setShowOnlyInstalled(v); handleFilterChange(); }}
            selectedInstallationId={selectedInstallationId}
            source={source}
            onSourceChange={(v) => { setSource(v); handleFilterChange(); }}
          />
        )}
      </div>

      {/* Table */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="hidden sm:table-cell w-12 sm:w-16">
                {t("table.cover")}
              </TableHead>
              <TableHead className="min-w-25">
                <Button
                  variant="ghost"
                  onClick={() => handleSort("name")}
                  className="p-0 hover:bg-transparent text-xs sm:text-sm"
                >
                  {t("table.song")}{" "}
                  <SortIcon
                    column="name"
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                  />
                </Button>
              </TableHead>
              <TableHead className="hidden sm:table-cell min-w-20">
                <Button
                  variant="ghost"
                  onClick={() => handleSort("artist")}
                  className="p-0 hover:bg-transparent text-xs sm:text-sm"
                >
                  {t("table.artist")}{" "}
                  <SortIcon
                    column="artist"
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                  />
                </Button>
              </TableHead>
              <TableHead className="hidden md:table-cell min-w-20">
                <Button
                  variant="ghost"
                  onClick={() => handleSort("album")}
                  className="p-0 hover:bg-transparent text-xs sm:text-sm"
                >
                  {t("table.album")}{" "}
                  <SortIcon
                    column="album"
                    sortBy={sortBy}
                    sortOrder={sortOrder}
                  />
                </Button>
              </TableHead>
              <TableHead className="hidden lg:table-cell min-w-25">
                {t("table.instruments")}
              </TableHead>

              <TableHead className="w-20 sm:w-32">
                {t("table.actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody
            ref={tbodyRef}
            // The virtualizer keeps the scroll position itself; the browser's
            // scroll anchoring would correct the same shift a second time
            style={virtualize ? { overflowAnchor: "none" } : undefined}
          >
            {loading ? (
              <LoadingSkeleton />
            ) : loadError ? (
              <TableRow>
                <TableCell colSpan={6} className="py-16 text-center">
                  <div
                    role="alert"
                    className="flex flex-col items-center gap-3 text-muted-foreground"
                  >
                    <AlertTriangle className="h-12 w-12 opacity-40" />
                    <p className="text-sm font-medium">{t("table.loadError")}</p>
                    <p className="text-xs">{t("table.loadErrorHint")}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => fetchData()}
                    >
                      {t("table.retry")}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-16 text-center">
                  <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <Music className="h-12 w-12 opacity-40" />
                    <p className="text-sm font-medium">
                      {t("table.noSongsFound")}
                    </p>
                    <p className="text-xs">{t("table.tryDifferentSearch")}</p>
                    {hasActiveSearch && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={clearAllFilters}
                      >
                        {t("table.clearFilters")}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : virtualize ? (
              <>
                {padTop > 0 && (
                  <tr aria-hidden style={{ height: padTop }}>
                    <td colSpan={6} className="p-0 border-0" />
                  </tr>
                )}
                {/* eslint-disable-next-line react-hooks/refs -- false positive: only state and the virtualizer's item list are read here */}
                {virtualItems.map((vi) => {
                  const music = data[vi.index];
                  if (!music) return null;
                  return (
                    <MusicRow
                      key={music.id}
                      music={music}
                      virtualIndex={vi.index}
                      measureRef={virtualizer.measureElement}
                      isAuthenticated={isAuthenticated}
                      toggleFavorite={toggleFavorite}
                      lists={nonFavoriteLists}
                      onAddToList={addSongToList}
                      onSongSelect={onSongSelect}
                      animationDelay={
                        vi.index >= batchStartIndex.current &&
                        !animatedIds.current.has(music.id ?? "")
                          ? Math.min(
                              (vi.index - batchStartIndex.current) * 30,
                              300,
                            )
                          : undefined
                      }
                    />
                  );
                })}
                {padBottom > 0 && (
                  <tr aria-hidden style={{ height: padBottom }}>
                    <td colSpan={6} className="p-0 border-0" />
                  </tr>
                )}
              </>
            ) : (
              // eslint-disable-next-line react-hooks/refs -- false positive: only state and the virtualizer's item list are read here
              data.map((music, index) => (
                <MusicRow
                  key={music.id}
                  music={music}
                  isAuthenticated={isAuthenticated}
                  toggleFavorite={toggleFavorite}
                  lists={nonFavoriteLists}
                  onAddToList={addSongToList}
                  onSongSelect={onSongSelect}
                  animationDelay={
                    index >= batchStartIndex.current
                      ? Math.min((index - batchStartIndex.current) * 30, 300)
                      : undefined
                  }
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Load More */}
      <div className="flex flex-col items-center gap-3">
        {/* Intersection Observer trigger element */}
        <div id="load-more-trigger" className="h-1" />

        {loadMoreError && !loadError && (
          <p
            role="alert"
            className="flex items-center gap-2 text-sm text-destructive"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {t("table.loadMoreError")}
          </p>
        )}

        {hasMore && !loadError && (
          <Button
            variant="outline"
            onClick={loadMore}
            disabled={loadingMore || loading}
            className="w-full sm:w-auto"
          >
            {loadingMore ? (
              <>
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current mr-2" />
                {t("table.loading") || "Loading..."}
              </>
            ) : (
              <>
                {loadMoreError
                  ? t("table.retry")
                  : t("table.loadMore") || "Load More"}
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
