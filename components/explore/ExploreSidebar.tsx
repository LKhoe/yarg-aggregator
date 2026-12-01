"use client";

import Link from "next/link";
import { PanelLeftClose, PanelLeftOpen, Library } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { CoverArt } from "@/components/explore/CoverArt";
import { Skeleton } from "@/components/ui/skeleton";
import { FAVORITES_ART } from "@/lib/explore";
import { cn } from "@/lib/utils";

export interface SidebarList {
  id: string;
  name: string;
  isFavorites: boolean;
  itemCount: number;
  covers?: string[];
}

interface ExploreSidebarProps {
  lists: SidebarList[];
  isAuthenticated: boolean;
  loading: boolean;
  activeListId: string | null;
  collapsed: boolean;
  onToggle: () => void;
  onOpenList: (list: SidebarList) => void;
}

/** Library column: the user's playlists, compact (covers only) or expanded. */
export function ExploreSidebar({
  lists,
  isAuthenticated,
  loading,
  activeListId,
  collapsed,
  onToggle,
  onOpenList,
}: ExploreSidebarProps) {
  const { t } = useTranslations();
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <nav
      aria-label={t("explore.library")}
      className={cn(
        "flex h-full flex-col rounded-xl border border-border/50 bg-card/70 backdrop-blur-sm transition-[width] duration-200",
        collapsed ? "w-[76px]" : "w-[76px] xl:w-64",
      )}
    >
      <div className="flex items-center gap-2 px-3 py-3">
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? t("explore.expandLibrary") : t("explore.collapseLibrary")}
          title={collapsed ? t("explore.expandLibrary") : t("explore.collapseLibrary")}
          className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground xl:flex"
        >
          <ToggleIcon className="h-5 w-5" />
        </button>
        <Library className="mx-auto h-6 w-6 text-muted-foreground xl:hidden" aria-hidden />
        {!collapsed && (
          <span className="hidden truncate font-bold xl:inline">{t("explore.library")}</span>
        )}
      </div>

      <ul className="flex-1 space-y-1 overflow-y-auto px-2 pb-3 scrollbar-thin">
        {loading &&
          Array.from({ length: 5 }).map((_, i) => (
            <li key={i} className="flex items-center gap-3 p-1.5">
              <Skeleton className="h-12 w-12 shrink-0 rounded-md" />
              {!collapsed && <Skeleton className="hidden h-4 flex-1 xl:block" />}
            </li>
          ))}

        {!loading &&
          lists.map((list) => {
            const name = list.isFavorites ? t("explore.favorites") : list.name;
            const active = list.id === activeListId;
            return (
              <li key={list.id}>
                <button
                  type="button"
                  onClick={() => onOpenList(list)}
                  title={name}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-md p-1.5 text-left transition-colors hover:bg-foreground/5",
                    active && "bg-foreground/10",
                  )}
                >
                  <div className="w-12 shrink-0">
                    <CoverArt
                      name={list.isFavorites ? FAVORITES_ART : list.name}
                      covers={list.isFavorites ? [] : list.covers}
                      icon={list.isFavorites ? "heart" : "list"}
                      sizes="48px"
                      className="shadow-none"
                    />
                  </div>
                  {!collapsed && (
                    <div className="hidden min-w-0 xl:block">
                      <p className={cn("truncate text-sm font-medium", active && "text-primary")}>{name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {t("explore.songCount", { count: list.itemCount })}
                      </p>
                    </div>
                  )}
                </button>
              </li>
            );
          })}

        {!loading && !isAuthenticated && !collapsed && (
          <li className="hidden rounded-lg bg-foreground/5 p-4 xl:block">
            <p className="text-sm font-semibold">{t("explore.signInTitle")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("explore.signInText")}</p>
            <Link
              href="/login"
              className="mt-3 inline-block rounded-full bg-foreground px-4 py-1.5 text-sm font-semibold text-background transition-transform hover:scale-105"
            >
              {t("explore.signIn")}
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
