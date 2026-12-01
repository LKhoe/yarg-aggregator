// Client helpers for the favorite toggle. Several views show the same song (the table row, the
// song detail card, the mobile drawer); a change made in one is broadcast so the others follow.

export const FAVORITE_CHANGE_EVENT = "yarg:favorite-change";

export interface FavoriteChange {
  songId: string;
  isFavorited: boolean;
}

/** Toggles the song in the signed-in user's Favorites list; resolves to the new state. */
export async function requestToggleFavorite(songId: string): Promise<boolean> {
  const response = await fetch("/api/favorites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ songId }),
  });
  if (!response.ok) throw new Error("Failed to toggle favorite");
  const { isFavorited } = (await response.json()) as { isFavorited: boolean };
  return !!isFavorited;
}

export function emitFavoriteChange(change: FavoriteChange, target: EventTarget = window): void {
  target.dispatchEvent(new CustomEvent<FavoriteChange>(FAVORITE_CHANGE_EVENT, { detail: change }));
}

/** Subscribes to favorite changes; returns the unsubscribe function. */
export function onFavoriteChange(
  listener: (change: FavoriteChange) => void,
  target: EventTarget = window,
): () => void {
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<FavoriteChange>).detail;
    if (detail && typeof detail.songId === "string") listener(detail);
  };
  target.addEventListener(FAVORITE_CHANGE_EVENT, handler);
  return () => target.removeEventListener(FAVORITE_CHANGE_EVENT, handler);
}
