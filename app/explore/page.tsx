"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Disc3 } from "lucide-react";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import BackgroundOrbs from "@/components/layout/BackgroundOrbs";
import { InstallationProvider } from "@/components/installations/InstallationSelector";
import { ExploreSidebar, type SidebarList } from "@/components/explore/ExploreSidebar";
import { ExploreHome } from "@/components/explore/ExploreHome";
import { CollectionView } from "@/components/explore/CollectionView";
import { ExploreSearchBar } from "@/components/explore/ExploreSearchBar";
import { SearchResults } from "@/components/explore/SearchResults";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { SongSelectEvent } from "@/components/data-table/MusicTable";
import { useTranslations } from "@/hooks/use-translations";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useUserLists } from "@/hooks/use-user-lists";
import { useSession } from "@/lib/auth-client";
import {
  collectionKey,
  collectionQuery,
  FAVORITES_ART,
  normalizeSearchTerm,
  parseCollection,
  type ExploreCollection,
  type ExploreData,
} from "@/lib/explore";
import type { PaginatedResponse, ProviderMusic } from "@/types";

const SongDetail = dynamic(() => import("@/components/song/SongDetail"), {
  loading: () => <div className="h-64 animate-pulse rounded-lg bg-muted" />,
  ssr: false,
});

const COLLAPSED_KEY = "explore:sidebar-collapsed";
const RECENT_LIMIT = 12;
const SEARCH_DEBOUNCE_MS = 300;

type Filters = { artist?: string; genre?: string; album?: string; charter?: string };

function useExploreData() {
  const [data, setData] = useState<ExploreData | null>(null);
  const [recent, setRecent] = useState<ProviderMusic[]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/explore", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: ExploreData) => {
        setData(d);
        setError(false);
      })
      .catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === "AbortError")) setError(true);
      });
    fetch(`/api/music?limit=${RECENT_LIMIT}&sortBy=createdAt&sortOrder=desc`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PaginatedResponse<ProviderMusic> | null) => d && setRecent(d.data))
      .catch(() => {});
    return () => ctrl.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return { data, recent, error, loading: !data && !error, retry };
}

function ExploreContent() {
  const { t } = useTranslations();
  const router = useRouter();
  const searchParams = useSearchParams();
  const collection = useMemo(() => parseCollection(searchParams), [searchParams]);
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  // --- Search: the term lives in the URL (?s=) so Back returns to the results ----------
  const urlSearch = searchParams.get("s") ?? "";
  const searchTerm = normalizeSearchTerm(urlSearch);
  const [input, setInput] = useState(urlSearch);
  // URL changed from outside (Back, or a card opened): mirror it into the field
  const [prevUrlSearch, setPrevUrlSearch] = useState(urlSearch);
  if (urlSearch !== prevUrlSearch) {
    setPrevUrlSearch(urlSearch);
    if (normalizeSearchTerm(input) !== searchTerm) setInput(urlSearch);
  }
  const searchTermRef = useRef(searchTerm);
  useEffect(() => {
    searchTermRef.current = searchTerm;
  }, [searchTerm]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const term = normalizeSearchTerm(input);
      const current = searchTermRef.current;
      if (term === current) return;
      if (term) {
        const url = `/explore?s=${encodeURIComponent(term)}`;
        // First keystroke adds a history entry (Back leaves the search); the rest replace it
        if (current) router.replace(url, { scroll: false });
        else router.push(url, { scroll: false });
      } else {
        router.replace("/explore", { scroll: false });
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input, router]);

  const { data: session, isPending } = useSession();
  const isAuthenticated = !!session?.user;
  const { lists: rawLists, loaded: listsLoaded } = useUserLists(isAuthenticated);
  const lists: SidebarList[] = useMemo(
    () => [...rawLists].sort((a, b) => Number(b.isFavorites) - Number(a.isFavorites)),
    [rawLists],
  );

  const explore = useExploreData();
  const [selectedSong, setSelectedSong] = useState<ProviderMusic | null>(null);
  const [externalFilter, setExternalFilter] = useState<Filters | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restores a per-viewer preference after hydration
      if (localStorage.getItem(COLLAPSED_KEY) === "1") setCollapsed(true);
    } catch {
      // storage unavailable: keep the default
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      } catch {
        // storage unavailable: the choice just isn't remembered
      }
      return !c;
    });
  }, []);

  const open = useCallback(
    (c: ExploreCollection, extra?: Record<string, string>) => {
      setExternalFilter(null);
      const qs = new URLSearchParams(collectionQuery(c));
      for (const [k, v] of Object.entries(extra ?? {})) qs.set(k, v);
      router.push(`/explore?${qs}`, { scroll: false });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [router],
  );

  const goHome = useCallback(() => {
    setExternalFilter(null);
    router.push("/explore", { scroll: false });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [router]);

  // Filters picked in the song detail: artist and genre open their own collection;
  // album and charter narrow the current list (or the recent songs from the shelves).
  const applyFilters = useCallback(
    (f: Filters) => {
      setSelectedSong((s) => (isDesktop ? s : null));
      if (f.artist) return open({ kind: "artist", value: f.artist });
      if (f.genre) return open({ kind: "genre", value: f.genre });
      if (collection) return setExternalFilter(f);
      const extra: Record<string, string> = {};
      if (f.album) extra.album = f.album;
      if (f.charter) extra.charter = f.charter;
      open({ kind: "recent" }, extra);
    },
    [collection, isDesktop, open],
  );

  const onSongSelect = useCallback((e: SongSelectEvent) => setSelectedSong(e.song), []);

  const header = useMemo(() => {
    if (!collection) return null;
    const d = explore.data;
    switch (collection.kind) {
      case "genre":
        return { title: collection.value, covers: d?.genres.find((g) => g.name === collection.value)?.covers ?? [] };
      case "artist":
        return { title: collection.value, covers: d?.artists.find((a) => a.name === collection.value)?.covers.slice(0, 1) ?? [] };
      case "decade":
        return {
          title: t("explore.decade", { decade: collection.value }),
          covers: d?.decades.find((x) => x.decade === collection.value)?.covers ?? [],
        };
      case "list": {
        const l = lists.find((x) => x.id === collection.value);
        if (l?.isFavorites) return { title: t("explore.favorites"), covers: [], artName: FAVORITES_ART, icon: "heart" as const };
        return { title: l?.name ?? t("explore.kind.list"), covers: l?.covers ?? [], icon: "list" as const };
      }
      case "origin":
        return { title: t("explore.brazil.title"), covers: d?.brazil?.covers ?? [] };
      case "search":
        return { title: `“${collection.value}”`, covers: [] };
      case "recent":
        return { title: t("explore.recent"), covers: explore.recent.map((s) => s.coverUrl).filter(Boolean).slice(0, 4) };
    }
  }, [collection, explore.data, explore.recent, lists, t]);

  const detail = selectedSong && (
    <SongDetail song={selectedSong} onClose={() => setSelectedSong(null)} onApplyFilters={applyFilters} />
  );

  return (
    <>
      <main className="relative z-10 mx-auto w-full max-w-[1800px] px-2 py-4 sm:px-4 lg:py-6">
        <div className="lg:grid lg:grid-cols-[auto_minmax(0,1fr)_300px] lg:gap-3 xl:grid-cols-[auto_minmax(0,1fr)_340px]">
          <aside className="sticky top-20 hidden h-[calc(100dvh-6rem)] lg:block">
            <ExploreSidebar
              lists={lists}
              isAuthenticated={isAuthenticated}
              loading={isPending || (isAuthenticated && !listsLoaded)}
              activeListId={collection?.kind === "list" ? collection.value : null}
              collapsed={collapsed}
              onToggle={toggleSidebar}
              onOpenList={(l) => open({ kind: "list", value: l.id })}
            />
          </aside>

          <div className="min-w-0 space-y-3">
            <ExploreSearchBar
              value={input}
              onChange={setInput}
              onSubmit={() => {
                const term = normalizeSearchTerm(input);
                if (term) open({ kind: "search", value: term });
              }}
            />
            <section className="glass min-h-[calc(100dvh-10rem)] min-w-0 overflow-hidden rounded-2xl p-3 sm:p-6">
              {searchTerm ? (
                <motion.div
                  key="search"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                >
                  <SearchResults term={searchTerm} onOpen={open} onSelectSong={setSelectedSong} />
                </motion.div>
              ) : collection && header ? (
                <motion.div
                  key={collectionKey(collection)}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                >
                  <CollectionView
                    collection={collection}
                    title={header.title}
                    covers={header.covers}
                    artName={"artName" in header ? header.artName : undefined}
                    icon={"icon" in header ? header.icon : undefined}
                    onBack={goHome}
                    onSongSelect={onSongSelect}
                    externalFilter={externalFilter}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="home"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                >
                  <ExploreHome
                    data={explore.data}
                    loading={explore.loading}
                    error={explore.error}
                    onRetry={explore.retry}
                    recent={explore.recent}
                    lists={lists}
                    onOpen={open}
                    onSelectSong={setSelectedSong}
                  />
                </motion.div>
              )}
            </section>
          </div>

          <aside className="glass sticky top-20 hidden h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl p-4 scrollbar-thin lg:block">
            <AnimatePresence mode="wait">
              {detail ? (
                <motion.div
                  key={selectedSong?.id ?? selectedSong?.name}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                >
                  {detail}
                </motion.div>
              ) : (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center text-muted-foreground"
                >
                  <Disc3 className="h-12 w-12 opacity-50" />
                  <p className="text-sm">{t("explore.pickSong")}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </aside>
        </div>
      </main>

      {!isDesktop && (
        <Drawer open={!!selectedSong} onOpenChange={(o) => !o && setSelectedSong(null)}>
          <DrawerContent>
            <DrawerHeader className="sr-only">
              <DrawerTitle>{t("songDetail.title")}</DrawerTitle>
            </DrawerHeader>
            <div className="max-h-[calc(100dvh-6rem)] overflow-y-auto p-4">{detail}</div>
          </DrawerContent>
        </Drawer>
      )}
    </>
  );
}

export default function ExplorePage() {
  return (
    <InstallationProvider>
      <div className="min-h-screen noise-overlay page-glow">
        <BackgroundOrbs />
        {/* Colour behind the glass panels, so the blur has something to frost */}
        <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute -left-32 top-24 h-[28rem] w-[28rem] rounded-full bg-[oklch(0.6_0.22_290/0.28)] blur-3xl" />
          <div className="absolute -right-24 top-1/3 h-[24rem] w-[24rem] rounded-full bg-[oklch(0.65_0.18_200/0.22)] blur-3xl" />
          <div className="absolute bottom-0 left-1/3 h-[22rem] w-[22rem] rounded-full bg-[oklch(0.7_0.17_40/0.18)] blur-3xl" />
        </div>
        <Header />
        {/* useSearchParams needs a Suspense boundary */}
        <Suspense fallback={<div className="mx-auto h-96 max-w-[1800px] animate-pulse rounded-xl bg-muted" />}>
          <ExploreContent />
        </Suspense>
        <Footer />
      </div>
    </InstallationProvider>
  );
}
