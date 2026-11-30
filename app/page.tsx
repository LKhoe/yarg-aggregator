"use client";

import { Suspense, useState, useRef, useCallback } from "react";
import { useTranslations } from "@/hooks/use-translations";
import dynamic from "next/dynamic";
import type { ProviderMusic } from "@/types";
import type { SongSelectEvent } from "@/components/data-table/MusicTable";

// Dynamically import heavy components
const MusicTable = dynamic(() => import("@/components/data-table/MusicTable"), {
  loading: () => <div className="animate-pulse bg-muted h-96 rounded-lg" />,
  ssr: false,
});

const SongDetail = dynamic(() => import("@/components/song/SongDetail"), {
  loading: () => <div className="animate-pulse bg-muted h-64 rounded-lg" />,
  ssr: false,
});

const UsersCard = dynamic(() => import("@/components/users/UsersCard"), {
  loading: () => <div className="animate-pulse bg-muted h-48 rounded-lg" />,
  ssr: false,
});

// Static imports for lightweight components
import { Toaster } from "@/components/ui/sonner";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import Hero from "@/components/home/Hero";
import BackgroundOrbs from "@/components/layout/BackgroundOrbs";
import { InstallationProvider } from "@/components/installations/InstallationSelector";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useMediaQuery } from "@/hooks/use-media-query";
import { AnimatePresence, motion } from "motion/react";
import { FadeIn } from "@/components/ui/fade-in";
import {
  FlyingGhost,
  type FlyingGhostOrigin,
} from "@/components/effects/FlyingGhost";

export default function HomePage() {
  const [totalSongs, setTotalSongs] = useState(0);
  const [selectedSong, setSelectedSong] = useState<ProviderMusic | null>(null);
  const [externalFilter, setExternalFilter] = useState<{
    artist?: string;
    genre?: string;
    album?: string;
    charter?: string;
  } | null>(null);
  const [ghostOrigin, setGhostOrigin] = useState<FlyingGhostOrigin | null>(
    null,
  );
  const { t, loading } = useTranslations();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const asideRef = useRef<HTMLElement>(null);

  const handleSongSelect = useCallback(
    (event: SongSelectEvent) => {
      if (isDesktop) {
        setGhostOrigin(event.rect);
      }
      setSelectedSong(event.song);
    },
    [isDesktop],
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <div className="flex-1 flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <InstallationProvider>
      <div
        className="min-h-screen noise-overlay"
        style={{
          background:
            "radial-gradient(ellipse 80% 60% at 50% -10%, oklch(0.18 0.04 280), var(--background))",
        }}
      >
        <BackgroundOrbs />

        <Header />

        <main className="container mx-auto py-4 sm:py-8 px-2 sm:px-4 relative z-10">
          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            <div className="space-y-6">
              <Hero totalSongs={totalSongs} />
              {/* MusicTable reads the URL (useSearchParams), which needs a Suspense boundary */}
              <Suspense
                fallback={<div className="animate-pulse bg-muted h-96 rounded-lg" />}
              >
                <MusicTable
                  onTotalChange={setTotalSongs}
                  onSongSelect={handleSongSelect}
                  externalFilter={externalFilter}
                />
              </Suspense>
            </div>

            <aside
              ref={asideRef}
              className="hidden lg:block space-y-4 lg:space-y-6 sticky top-20 self-start max-h-[calc(100vh-2rem)] overflow-hidden"
            >
              <AnimatePresence mode="wait">
                {selectedSong && (
                  <motion.div
                    key={selectedSong.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.25, ease: "easeOut" }}
                  >
                    <SongDetail
                      song={selectedSong}
                      onClose={() => setSelectedSong(null)}
                      onApplyFilters={setExternalFilter}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
              <FadeIn>
                <UsersCard />
              </FadeIn>
            </aside>
          </div>
        </main>

        <Footer />

        {/* Mobile drawer for song details */}
        {!isDesktop && (
          <Drawer
            open={!!selectedSong}
            onOpenChange={(open) => !open && setSelectedSong(null)}
          >
            <DrawerContent>
              <DrawerHeader className="sr-only">
                <DrawerTitle>{t("songDetail.title")}</DrawerTitle>
              </DrawerHeader>
              <div className="p-4 overflow-y-auto max-h-[calc(100dvh-6rem)]">
                <SongDetail
                  song={selectedSong}
                  onClose={() => setSelectedSong(null)}
                  onApplyFilters={setExternalFilter}
                />
              </div>
            </DrawerContent>
          </Drawer>
        )}

        {/* Flying ghost animation from row → card */}
        {ghostOrigin && (
          <FlyingGhost
            origin={ghostOrigin}
            targetRef={asideRef}
            onComplete={() => setGhostOrigin(null)}
          />
        )}

        <Toaster />
      </div>
    </InstallationProvider>
  );
}
