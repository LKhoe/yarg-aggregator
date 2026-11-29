import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// The client t() has no fallback: a missing key renders the key itself
// (contexts/TranslationContext.tsx). These checks keep every locale complete.

const ROOT = join(__dirname, "..");
const LOCALES = ["en", "pt-BR", "es", "fr", "de", "ja", "zh"];
const SOURCE_DIRS = ["app", "components", "contexts", "hooks", "lib"];

function flatten(value: unknown, prefix = "", out = new Map<string, unknown>()) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) {
      flatten(v, prefix ? `${prefix}.${k}` : k, out);
    }
  } else {
    out.set(prefix, value);
  }
  return out;
}

const messages = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    flatten(
      JSON.parse(readFileSync(join(ROOT, "messages", `${locale}.json`), "utf8")),
    ),
  ]),
);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("messages/*.json", () => {
  it("has exactly the 7 locale files", () => {
    const files = readdirSync(join(ROOT, "messages"))
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.replace(/\.json$/, ""))
      .sort();
    expect(files).toEqual([...LOCALES].sort());
  });

  it.each(LOCALES.filter((l) => l !== "en"))(
    "%s has the same keys as en",
    (locale) => {
      const en = [...messages.en.keys()];
      const other = messages[locale];
      expect(en.filter((k) => !other.has(k)), "missing").toEqual([]);
      expect(
        [...other.keys()].filter((k) => !messages.en.has(k)),
        "not in en",
      ).toEqual([]);
    },
  );

  it.each(LOCALES)("%s has only non-empty strings", (locale) => {
    const nonEmpty = (v: unknown) => typeof v === "string" && v.trim() !== "";
    // Arrays of strings are allowed (e.g. metadata keywords)
    const bad = [...messages[locale]].filter(([, v]) =>
      Array.isArray(v) ? !v.every(nonEmpty) : !nonEmpty(v),
    );
    expect(bad.map(([k]) => k)).toEqual([]);
  });

  it("has every literal t(\"...\") key used in the code", () => {
    const missing: string[] = [];
    for (const dir of SOURCE_DIRS) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        const code = readFileSync(file, "utf8");
        // t("a.b") / t('a.b'), including t(\n "a.b"); dynamic keys are skipped
        for (const m of code.matchAll(/\bt\(\s*["']([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)["']/g)) {
          if (!messages.en.has(m[1])) {
            missing.push(`${relative(ROOT, file)}: ${m[1]}`);
          }
        }
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });
});
