"use client";

import { useState, useEffect, useCallback, useMemo } from "react";

interface UserList {
  id: string;
  name: string;
  slug: string;
  isFavorites: boolean;
  isPublic: boolean;
  itemCount: number;
  /** Covers of the first songs in the list (up to 4), for the mosaic. */
  covers?: string[];
}

export function useUserLists(isAuthenticated: boolean) {
  const [lists, setLists] = useState<UserList[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the cached lists on sign-out
      setLists([]);
      setLoaded(false);
      return;
    }

    let cancelled = false;

    async function fetchLists() {
      try {
        const response = await fetch("/api/lists");
        if (!response.ok) return;
        const data: UserList[] = await response.json();
        if (!cancelled) {
          setLists(data);
          setLoaded(true);
        }
      } catch {
        // silently fail
      }
    }

    fetchLists();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  const nonFavoriteLists = useMemo(
    () => lists.filter((l) => !l.isFavorites),
    [lists],
  );

  const addSongToList = useCallback(async (listId: string, songId: string) => {
    const response = await fetch(`/api/lists/${listId}/songs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ songId }),
    });

    if (!response.ok) {
      throw new Error("Failed to add song to list");
    }

    return response.json();
  }, []);

  return { lists, nonFavoriteLists, addSongToList, loaded };
}
