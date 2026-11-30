// Client-safe (no DB imports): shared by services/songs/helpers.ts and the cache page.

/** Drops (..)/[..] groups, accents, punctuation and case; "&" becomes "and" */
export function normalizeBase(text: string): string {
  return text
    .replace(/\(.*?\)|\[.*?\]/g, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
