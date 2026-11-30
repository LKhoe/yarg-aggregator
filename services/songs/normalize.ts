// Song identity key. Client-safe (no DB imports): shared by services/songs/helpers.ts, the boot-time
// re-key (services/songs/rekey.ts) and the cache page.
//
//   key = titleKey(title) + "|" + artistKeyPart(artist name)
//
// The pipeline passes the alias target's name when the artist has one ("Mot�rhead" → "Motörhead");
// the boot-time re-key passes the stored artist row's name. Both drop case, accents and punctuation,
// so every spelling merged into one artist row gives the same key.

import { canonicalName, stripLatinAccents } from "@/services/names/name-key";

// A version word ends the identity part of a bracket group or of a " - " suffix:
// "Song (Live)" = "Song", but "Song (RB3 Version)" keeps "rb3" (another chart of the same song is
// stored as its own song). Outside brackets/dash suffixes the words are part of the title
// ("Live Forever", "Be With You").
const VERSION_WORD = /\b(remix|radio edit|edit|live|extended|mix|version)\b.*$/i;
// Featured artists: "Song feat. X", "Song ft. X", "Song featuring X" (not at the start of the title).
const FEAT = /\s(?:feat\.|ft\.|feat\s|ft\s|featuring\s).*$/i;

function keyText(text: string): string {
  return stripLatinAccents(text)
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Bracket groups: dropped, or cut at their version word; then the same for a " - " suffix. */
function dropSuffixes(title: string): string {
  const groups = title.replace(/\((.*?)\)|\[(.*?)\]|【(.*?)】/g, (_, a, b, c) => {
    const inner: string = a ?? b ?? c ?? "";
    return VERSION_WORD.test(inner) ? ` ${inner.replace(VERSION_WORD, "")} ` : "";
  });
  const dash = groups.search(/\s[-–—]\s/);
  if (dash < 0) return groups;
  const suffix = groups.slice(dash);
  return VERSION_WORD.test(suffix) ? groups.slice(0, dash) + suffix.replace(VERSION_WORD, "") : groups;
}

/** Title part: brackets and version suffixes as above, featured artists, accents, punctuation and case. */
export function titleKey(title: string): string {
  const canonical = canonicalName(title);
  const stripped = dropSuffixes(canonical.replace(FEAT, ""));
  return keyText(stripped) || keyText(canonical) || canonical.toLowerCase();
}

/** Artist part: (..)/[..] groups and featured artists dropped, then like the title. */
export function artistKeyPart(artist: string): string {
  const canonical = canonicalName(artist);
  const stripped = canonical.replace(/\(.*?\)|\[.*?\]|【.*?】/g, "").replace(FEAT, "");
  return keyText(stripped) || keyText(canonical) || canonical.toLowerCase();
}

export function songKey(title: string, artist: string): string {
  return `${titleKey(title)}|${artistKeyPart(artist)}`;
}
