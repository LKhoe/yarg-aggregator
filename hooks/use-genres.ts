"use client";

import { useState, useEffect, useRef } from "react";

export interface Genre {
  id: string;
  name: string;
}

// Module-level cache — genres change only when a provider sync runs
let cachedGenres: Genre[] | null = null;

/** All genres, or only those of the songs in `listId` when given (fetched per list, not cached). */
export function useGenres(listId?: string) {
  const all = useAllGenres(!listId);
  const scoped = useListGenres(listId);
  return listId ? scoped : all;
}

function useListGenres(listId: string | undefined) {
  const [state, setState] = useState<{ listId?: string; genres: Genre[] }>({ genres: [] });

  useEffect(() => {
    if (!listId) return;
    const ctrl = new AbortController();
    fetch(`/api/genres?list=${encodeURIComponent(listId)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { genres: Genre[] } | null) => setState({ listId, genres: d?.genres ?? [] }))
      .catch(() => {});
    return () => ctrl.abort();
  }, [listId]);

  const loaded = state.listId === listId;
  return { genres: loaded ? state.genres : [], loading: !loaded };
}

function useAllGenres(enabled: boolean) {
  const [genres, setGenres] = useState<Genre[]>(cachedGenres ?? []);
  const [loading, setLoading] = useState(cachedGenres === null);
  const isMounted = useRef(false);

  useEffect(() => {
    isMounted.current = true;

    if (cachedGenres !== null || !enabled) {
      return () => { isMounted.current = false; };
    }

    async function fetchAllGenres() {
      setLoading(true);
      try {
        const response = await fetch("/api/genres?all=true");
        if (response.ok) {
          const result = await response.json();
          cachedGenres = result.genres as Genre[];
          if (isMounted.current) {
            setGenres(cachedGenres);
          }
        }
      } catch (error) {
        console.error("Error fetching genres:", error);
      } finally {
        if (isMounted.current) {
          setLoading(false);
        }
      }
    }

    fetchAllGenres();
    return () => {
      isMounted.current = false;
    };
  }, [enabled]);

  return { genres, loading };
}
