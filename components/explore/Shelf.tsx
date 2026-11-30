"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";

interface ShelfProps {
  title: string;
  onShowAll?: () => void;
  children: ReactNode;
}

/** A titled row of cards that scrolls sideways, with arrow buttons on wide screens. */
export function Shelf({ title, onShowAll, children }: ShelfProps) {
  const { t } = useTranslations();
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({
      start: el.scrollLeft <= 4,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [update]);

  const scroll = (dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <section className="group/shelf space-y-3">
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{title}</h2>
        {onShowAll && (
          <button
            type="button"
            onClick={onShowAll}
            className="shrink-0 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground hover:underline"
          >
            {t("explore.showAll")}
          </button>
        )}
      </div>
      <div className="relative">
        <div
          ref={ref}
          onScroll={update}
          className="-mx-2 flex snap-x snap-mandatory gap-1 overflow-x-auto px-0 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {children}
        </div>
        {!edges.start && (
          <ShelfArrow side="left" label={t("explore.scrollLeft")} onClick={() => scroll(-1)} />
        )}
        {!edges.end && (
          <ShelfArrow side="right" label={t("explore.scrollRight")} onClick={() => scroll(1)} />
        )}
      </div>
    </section>
  );
}

function ShelfArrow({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`absolute top-[35%] hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-background/90 text-foreground opacity-0 shadow-lg ring-1 ring-border transition-opacity group-hover/shelf:opacity-100 focus-visible:opacity-100 md:flex ${side === "left" ? "left-1" : "right-1"}`}
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}

interface ShelfCardProps {
  title: string;
  subtitle?: string;
  art: ReactNode;
  onClick: () => void;
}

/** Card inside a shelf: cover, title and a muted subtitle, Spotify-style hover. */
export function ShelfCard({ title, subtitle, art, onClick }: ShelfCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group/card w-36 shrink-0 snap-start rounded-lg p-2 text-left transition-colors hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:outline-none sm:w-44"
    >
      <div className="transition-transform duration-200 group-hover/card:-translate-y-0.5">{art}</div>
      <p className="mt-2 truncate text-sm font-semibold">{title}</p>
      {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
    </button>
  );
}
