import { z } from "zod";
import { isProviderSource, type ProviderSource } from "@/types";

/** `[id]` route segment. */
export const idParams = z.object({ id: z.string() });

/**
 * Lenient integer query param: first value wins, anything that isn't an integer falls back to `fallback`,
 * and the result is clamped to `[min, max]`. Mirrors the old hand-written `parseInt` + `Math.min/max` code.
 */
export function lenientInt(fallback: number, min: number, max = Number.MAX_SAFE_INTEGER) {
  return z.preprocess(
    (v) => (Array.isArray(v) ? v[0] : v),
    z
      .string()
      .optional()
      .transform((v) => {
        const n = parseInt(v || String(fallback), 10);
        return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
      }),
  );
}

/** A provider source (`enchor` | `rhythmverse`), with the message clients already show. */
export const providerSource = z.custom<ProviderSource>(isProviderSource, {
  error: "Invalid source. Must be enchor or rhythmverse",
});
