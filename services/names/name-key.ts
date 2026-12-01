// Canonical names and identity keys for artists, albums and genres.
// Pure and client-safe (no DB imports): used by the song pipeline, the boot-time merge and the admin review.
//
// Levels of equivalence (each includes the previous ones):
//   1. NFC, whitespace and case            "MERCYME" = "MercyMe"
//   2. mojibake repaired                   "QueensrÃ¿che" = "Queensrÿche"
//   3. Latin accents dropped               "Queensryche" = "Queensrÿche"
//   4. punctuation / separators            "Blink 182" = "blink-182", "A/B" = "A / B"
// `nameKey()` implements levels 1–4 and is merged automatically.
//   5. collaboration words                 "Jay-Z & Linkin Park" = "Jay-Z, Linkin Park"
// `collabKey()` implements level 5; it only *suggests* merges for manual review.

// Windows-1252 characters in 0x80–0x9F (what a UTF-8 byte in that range becomes when read as CP1252).
const CP1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88,
  "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93,
  "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b,
  "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

// A UTF-8 lead byte (Ã Â Å Ä Æ Ð Ñ Ø Ù or â for 3-byte sequences) followed by a continuation byte.
const MOJIBAKE_HINT = /[ÂÃÄÅÆÐÑØÙâ][\u0080-¿€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;

const utf8 = new TextDecoder("utf-8", { fatal: true });

/**
 * Repairs UTF-8 text that was decoded as Latin-1/Windows-1252 ("QueensrÃ¿che" → "Queensrÿche").
 * Only when the whole string re-decodes as strict UTF-8; anything else is returned unchanged.
 */
export function fixMojibake(text: string): string {
  if (!MOJIBAKE_HINT.test(text)) return text;
  const bytes: number[] = [];
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code < 0x100) bytes.push(code);
    else if (CP1252[ch] !== undefined) bytes.push(CP1252[ch]);
    else return text;
  }
  try {
    return utf8.decode(Uint8Array.from(bytes));
  } catch {
    return text;
  }
}

/** The text to store and show: mojibake repaired, NFC, single spaces, trimmed. */
export function canonicalName(text: string): string {
  return fixMojibake(text).normalize("NFC").replace(/\s+/g, " ").trim();
}

/** Drops Latin combining accents only (keeps e.g. Japanese dakuten, which change the character). */
export function stripLatinAccents(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC");
}

/** U+FFFD, or "?" between two letters: characters lost by a bad encoding upstream. */
const LOSSY = /�|(?<=\p{L})\?+(?=\p{L})/gu;

export function hasLossyChars(text: string): boolean {
  return new RegExp(LOSSY.source, "u").test(text);
}

/**
 * Picks `clean` when `lossy` is the same text with characters lost upstream: every run of n "?" / U+FFFD
 * stands for 1..n characters (one per UTF-8 byte at most: "ã" → "??", Latin-1 "ã" → "?"), the rest must
 * match ignoring case. Otherwise `lossy` is kept: a different text is never swapped in.
 * E.g. ("N?o Deixo N?o", "Não Deixo Não") → "Não Deixo Não"; ("Am I FRENZY??", "Am I FRENZY??") unchanged.
 */
export function preferUnlossy(lossy: string, clean: string | null | undefined): string {
  if (!clean || clean === lossy || !/[?�]/.test(lossy) || /�/.test(clean)) return lossy;
  // The clean text must restore at least one character ("Na�ve" → "Na?ve" or a mere change of case is not a fix)
  const lost = (text: string) => text.match(/[?�]/g)?.length ?? 0;
  if (lost(clean) >= lost(lossy)) return lossy;
  const source = lossy
    .split(/([?�]+)/)
    // A run matches non-ASCII characters, or "?" itself when the clean text has a real one
    .map((part, i) =>
      i % 2 === 1 ? `[^\\x00-\\x3e\\x40-\\x7f]{1,${part.length}}` : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${source}$`, "iu").test(clean.normalize("NFC")) ? clean : lossy;
}

/**
 * Identity key, levels 1–4: case, Latin accents and punctuation are ignored; "&", "," and "+" are kept
 * (they separate collaborators, level 5). Never empty: a name made only of symbols ("!!!") keys on itself.
 */
export function nameKey(text: string): string {
  const base = stripLatinAccents(canonicalName(text)).toLowerCase();
  const key = base
    .replace(/[^\p{L}\p{N}&,+]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return key || base;
}

const COLLAB_WORDS = /\s*(?:&|,|\+|\band\b|\bfeat\b|\bft\b|\bfeaturing\b|\bwith\b|\bvs\b)\s*/g;

/** Level 5: also ignores the words and symbols that join collaborators. For review suggestions only. */
export function collabKey(text: string): string {
  return nameKey(text).replace(COLLAB_WORDS, " ").replace(/\s+/g, " ").trim() || nameKey(text);
}

/**
 * Regex (over `nameKey` values) that matches the names a lossy name could have been,
 * e.g. "Mot�rhead" → /^mot.{1}rhead$/u. Null when the name has no lossy characters.
 */
export function lossyPattern(text: string): RegExp | null {
  const marked = stripLatinAccents(canonicalName(text))
    .toLowerCase()
    .replace(LOSSY, (run) => `\u0000${run.length}\u0000`);
  if (!marked.includes("\u0000")) return null;
  const parts = marked.split(/\u0000(\d+)\u0000/);
  let source = "";
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) source += `\\p{L}{1,${parts[i]}}`;
    else {
      const literal = parts[i].replace(/[^\p{L}\p{N}&,+]+/gu, " ").replace(/\s+/g, " ");
      source += literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source.trim()}$`, "u");
}

/** Higher is a better spelling to show: no lossy chars, not ALL CAPS, has accents (more information). */
export function spellingScore(text: string): number {
  const name = canonicalName(text);
  let score = 0;
  if (!hasLossyChars(name) && !name.includes("?")) score += 4;
  if (fixMojibake(text) === text) score += 2;
  const letters = name.replace(/[^\p{L}]/gu, "");
  if (letters !== letters.toUpperCase() || letters.length <= 4) score += 1;
  if (/[^\u0000-\u007f]/.test(name) && stripLatinAccents(name) !== name) score += 1;
  return score;
}

export interface NameCandidate {
  id: string;
  name: string;
  songs: number;
}

/**
 * Winner of a group of equivalent rows: the row to keep (most songs) and the spelling to show
 * (the most used spelling that is not lossy/mojibake; ties go to the better-looking one).
 */
export function pickWinner<T extends NameCandidate>(rows: T[]): { keep: T; displayName: string } {
  const byScore = (a: T, b: T) =>
    b.songs - a.songs || spellingScore(b.name) - spellingScore(a.name) || a.id.localeCompare(b.id);
  const keep = [...rows].sort(byScore)[0];

  const spellings = new Map<string, number>();
  for (const r of rows) {
    const name = canonicalName(r.name);
    spellings.set(name, (spellings.get(name) ?? 0) + r.songs);
  }
  const displayName = [...spellings.entries()].sort(
    ([a, na], [b, nb]) =>
      Number(spellingScore(b) >= 6) - Number(spellingScore(a) >= 6) ||
      nb - na ||
      spellingScore(b) - spellingScore(a) ||
      a.localeCompare(b),
  )[0][0];
  return { keep, displayName };
}
