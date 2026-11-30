"use client";

import { forwardRef } from "react";
import { Search, X } from "lucide-react";
import { useTranslations } from "@/hooks/use-translations";
import { MAX_SEARCH_LENGTH } from "@/lib/explore";

interface ExploreSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  /** Enter: open every matching song. */
  onSubmit: () => void;
}

/** Rounded search field: songs or artists. Escape clears it. */
export const ExploreSearchBar = forwardRef<HTMLInputElement, ExploreSearchBarProps>(function ExploreSearchBar(
  { value, onChange, onSubmit },
  ref,
) {
  const { t } = useTranslations();

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="group relative"
    >
      <Search
        className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within:text-foreground"
        aria-hidden
      />
      <input
        ref={ref}
        type="search"
        value={value}
        maxLength={MAX_SEARCH_LENGTH}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            onChange("");
          }
        }}
        placeholder={t("explore.search.placeholder")}
        aria-label={t("explore.search.placeholder")}
        enterKeyHint="search"
        autoComplete="off"
        className="h-12 w-full rounded-full border border-border/50 bg-card/70 pl-12 pr-12 text-base backdrop-blur-sm transition-colors placeholder:text-muted-foreground hover:bg-card focus:border-foreground/40 focus:bg-card focus:outline-none focus:ring-2 focus:ring-primary/30 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={t("explore.search.clear")}
          className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </form>
  );
});
