import { sql, type AnyColumn, type SQL } from "drizzle-orm";

/**
 * Trigram SQL for the music search. The query is always a bound parameter.
 *
 * `similarity(text, q)` compares the query with the whole text, so every extra word in a long
 * title ("Flower In A Hurricane (ft Tame Impala, SZA, ...) [from GTAVI]") pulls the score down
 * and a short title that shares only part of the query wins. `word_similarity(q, text)` compares
 * the query with the best-matching run of words inside the text instead (1.0 when the text
 * contains the query).
 */

type Text = AnyColumn | SQL;

/**
 * Text close to the query as a whole (`%`, pg_trgm.similarity_threshold, default 0.3) or that
 * contains it as a run of words (`<%`, pg_trgm.word_similarity_threshold, default 0.6).
 * The GIN gin_trgm_ops indexes serve both operators; `similarity(...) >= x` could use none.
 */
export function trigramMatch(text: Text, query: string): SQL {
  return sql`(${text} % ${query} OR ${query} <% ${text})`;
}

/** Weight of the whole-text similarity in a word match: among texts that contain the query, the shorter ranks first */
const WHOLE_TEXT_TIEBREAK = 0.1;

/**
 * Score in [0, 1]: 1 for an exact match, then texts containing the query (0.9 to 1, shorter
 * first), then plain fuzzy matches by whole-text similarity.
 */
export function trigramScore(text: Text, query: string): SQL {
  return sql`GREATEST(
    similarity(${text}, ${query}),
    word_similarity(${query}, ${text}) * ${sql.raw(String(1 - WHOLE_TEXT_TIEBREAK))}
      + similarity(${text}, ${query}) * ${sql.raw(String(WHOLE_TEXT_TIEBREAK))}
  )`;
}
