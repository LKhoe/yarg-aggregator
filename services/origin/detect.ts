// Guesses whether an artist is Brazilian from what the catalog has: the artist name and each song's
// title, album and genre. There are no lyrics or countries, so the decision is per artist (its whole
// catalogue is a far stronger signal than one short title) and conservative:
//
//   - a genre that names Brazil ("Brazilian Rock", "Rock Nacional")       → br
//   - Portuguese text AND a Brazilian genre (MPB, Sertanejo, Samba, ...)  → br
//   - only one of the two, or a Portugal hint (Fado, "Portuguese ...")    → pending (an admin decides)
//   - nothing                                                             → null
//
// Portuguese text alone never decides: Portugal's bands write the same language.
// Pure and client-safe (no DB imports).

export type Origin = "br" | "not_br";
export type DetectedOrigin = "br" | "pending" | null;

export interface OriginSong {
  title: string;
  album?: string | null;
  genre?: string | null;
}

export interface OriginReport {
  origin: DetectedOrigin;
  /** Songs (plus the artist name) whose text reads as Portuguese. */
  portugueseSongs: number;
  songs: number;
  /** Distinct matching genres, as written in the catalog. */
  brazilGenres: string[];
  brazilianStyleGenres: string[];
  portugalGenres: string[];
  /** Up to 5 titles that read as Portuguese, for the admin review. */
  examples: string[];
}

/** Lowercase, no accents, words separated by single spaces. */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Genres are matched on folded text (no accents), as whole words.
const BRAZIL_GENRE = /\b(brazil|brazilian|brasil|brasileir[oa]|mpb)\b/;
const BRAZILIAN_STYLE_GENRE =
  /\b(sertanejo|forro|pagode|samba|axe|bossa nova|funk carioca|baile funk|piseiro|pisadinha|arrocha|tecnobrega|brega|manguebeat|mangue beat|baiao|frevo|choro|xote|maracatu|tropicalia|swingueira|rock nacional)\b/;
const PORTUGAL_GENRE = /\b(fado|portugal|portuguese|portugues|portuguesa|pimba|kizomba)\b/;

// Words that are Portuguese and (almost) never Spanish, Italian, French or English. Folded.
const PT_WORDS = new Set([
  "nao", "voce", "voces", "coracao", "coracoes", "saudade", "saudades", "pra", "pras", "meu", "minha",
  "meus", "minhas", "teu", "tua", "nos", "eu", "uma", "uns", "umas", "com", "sem", "mais", "muito",
  "muita", "tudo", "quando", "onde", "agora", "ela", "ele", "elas", "eles", "isso", "isto", "esse", "essa",
  "aquele", "aquela", "tambem", "entao", "coisa", "coisas", "gente", "obrigado", "olhos", "noite",
  "seu", "sua", "nossa", "nosso", "estou", "sou", "vou", "tem", "foi", "quero", "fazer", "ninguem",
  "alguem", "cidade", "rua", "chao", "mae", "pai", "garota", "menina", "menino", "cancao", "sei", "quem",
  "amanha", "hoje", "ontem", "beijo", "dancar", "cantar", "sonho", "sonhos", "dos", "faz", "vem", "vai",
  "das", "nas", "ao", "aos", "numa", "num", "pela", "pelo", "lua", "ceu", "filho", "filhos", "homem",
  "deus", "fim", "jeito", "outra", "outro", "comigo", "sozinho", "mulher", "estrela", "sao",
  "sozinha", "saudosa", "felicidade", "liberdade", "verdade", "paixao", "solidao", "cancoes", "cabeca",
  "brasil", "carnaval", "favela", "morro", "sertao", "bahia", "sampa", "recife", "minas",
]);
// Common in Portuguese but shared with Spanish/Italian: count only next to a stronger signal.
const PT_WEAK = new Set(["do", "no", "na", "da", "de", "e", "o", "a", "os", "as", "que", "tudo", "nada", "tempo", "amor", "sol"]);
// Spanish (and Italian/French) words that Portuguese does not use.
const ES_WORDS = new Set([
  "el", "y", "los", "las", "del", "una", "con", "corazon", "cancion", "mi", "yo", "eres", "estoy",
  "quiero", "cuando", "donde", "ahora", "noche", "ojos", "hasta", "pero", "muy", "cielo", "mujer",
  "hombre", "il", "le", "les", "et", "di", "che", "per", "sono", "je", "mio", "mia", "sin", "dios",
  "luna", "nuestra", "nuestro", "mucho", "siempre", "tiempo", "todos", "mauvais", "mon", "sur", "nous",
  "vous", "pas", "moi", "toi", "avec", "pour", "dans",
]);
// Shared by Portuguese and Spanish: listed in PT_WORDS for the Portuguese side, but cancelled here.
const SHARED = new Set(["vida", "mundo", "sempre", "nunca", "contigo", "mar", "musica"]);

/**
 * How Portuguese a short text reads: >= 2 is a confident yes. Accents that only Portuguese uses
 * (ã õ, "ção") count double; Spanish markers (ñ ¿ ¡, "ción", Spanish-only words) count against.
 */
export function portugueseScore(text: string): number {
  if (!text) return 0;
  const lower = text.toLowerCase();
  let score = 0;
  // Vietnamese also writes ã: its other letters (or "ãy", never Portuguese) rule Portuguese out.
  if (/ãy/.test(lower)) return -5;
  if (/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịĩọỏốồổỗộớờởỡợụủũứừửữựỳỵỷỹ]/.test(lower)) return -5;
  if (/[ãõ]/.test(lower)) score += 2;
  if (/ç[aou]/.test(lower)) score += 2;
  // French "ça" on its own (Portuguese never writes it as a word).
  if (/(^|[^a-zà-ÿ])ça(?![a-zà-ÿ])/.test(lower)) score -= 3;
  if (/[ñ¿¡]/.test(lower)) score -= 3;
  if (/ci[oó]n(es)?\b/.test(lower)) score -= 2;
  // "é" on its own is the Portuguese "is" (Spanish "es", French "est").
  if (/(^|\s)é(\s|$)/.test(lower)) score += 1;

  let strong = 0;
  let weak = 0;
  for (const w of fold(text).split(" ")) {
    if (!w) continue;
    // A word ending in nh/lh + vowel: Portuguese spelling ("sonho", "olhos", "minha"), absent from
    // Spanish and Italian. Only at the end, so English "Manhattan" or "Valhalla" don't count.
    if (/[aeiou](nh|lh)(o|a|os|as|e|es)$/.test(w)) score += 1;
    if (SHARED.has(w)) weak++;
    else if (PT_WORDS.has(w)) strong++;
    else if (PT_WEAK.has(w)) weak++;
    if (ES_WORDS.has(w) && !PT_WORDS.has(w)) score -= 1.5;
  }
  score += strong;
  if (strong > 0 || score > 0) score += Math.min(weak, 2) * 0.5;
  return score;
}

const PT_THRESHOLD = 2;
/** Share of an artist's songs that must read as Portuguese to count. */
const PT_RATIO = 0.3;

export function detectOrigin(artistName: string, songs: OriginSong[]): OriginReport {
  const brazilGenres = new Set<string>();
  const styleGenres = new Set<string>();
  const portugalGenres = new Set<string>();
  const examples: string[] = [];
  let portugueseSongs = 0;

  for (const s of songs) {
    const g = s.genre?.trim();
    if (g) {
      const f = fold(g);
      if (PORTUGAL_GENRE.test(f)) portugalGenres.add(g);
      else if (BRAZIL_GENRE.test(f)) brazilGenres.add(g);
      else if (BRAZILIAN_STYLE_GENRE.test(f)) styleGenres.add(g);
    }
    // Title first; the album only adds to it (one Portuguese album name covers its songs).
    const score = portugueseScore(s.title) + Math.max(0, portugueseScore(s.album ?? "")) * 0.5;
    if (score >= PT_THRESHOLD) {
      portugueseSongs++;
      if (examples.length < 5 && !examples.includes(s.title)) examples.push(s.title);
    }
  }

  // The artist name counts as one more song ("Os Paralamas do Sucesso", "Legião Urbana").
  const nameIsPortuguese = portugueseScore(artistName) >= PT_THRESHOLD;
  const total = songs.length + 1;
  const ptCount = portugueseSongs + (nameIsPortuguese ? 1 : 0);
  // One Portuguese-looking title among many English ones is noise.
  const portuguese = ptCount >= 1 && ptCount / total >= PT_RATIO && (ptCount >= 2 || total <= 3);

  let origin: DetectedOrigin = null;
  if (portugalGenres.size > 0) origin = portuguese || brazilGenres.size > 0 || styleGenres.size > 0 ? "pending" : null;
  else if (brazilGenres.size > 0) origin = "br";
  else if (portuguese && styleGenres.size > 0) origin = "br";
  else if (portuguese || styleGenres.size > 0) origin = "pending";

  return {
    origin,
    portugueseSongs: ptCount,
    songs: total,
    brazilGenres: [...brazilGenres],
    brazilianStyleGenres: [...styleGenres],
    portugalGenres: [...portugalGenres],
    examples,
  };
}
