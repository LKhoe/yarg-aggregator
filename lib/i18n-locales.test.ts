import { describe, expect, it } from "vitest";
import {
  isSupportedLocale,
  matchAcceptLanguage,
  matchLocale,
} from "./i18n-locales";

describe("isSupportedLocale", () => {
  it("accepts only exact supported values", () => {
    expect(isSupportedLocale("pt-BR")).toBe(true);
    expect(isSupportedLocale("pt")).toBe(false);
    expect(isSupportedLocale("../etc")).toBe(false);
    expect(isSupportedLocale(undefined)).toBe(false);
  });
});

describe("matchLocale", () => {
  it.each([
    ["pt-BR", "pt-BR"],
    ["pt-br", "pt-BR"],
    ["pt", "pt-BR"],
    ["pt-PT", "pt-BR"],
    ["es-MX", "es"],
    ["zh-CN", "zh"],
    ["zh-TW", "zh"],
    ["en-US", "en"],
    ["ja", "ja"],
    ["fr_CA", "fr"],
  ])("%s -> %s", (tag, expected) => {
    expect(matchLocale(tag)).toBe(expected);
  });

  it("returns null for unsupported or empty tags", () => {
    expect(matchLocale("ru")).toBeNull();
    expect(matchLocale("*")).toBeNull();
    expect(matchLocale("")).toBeNull();
    expect(matchLocale(null)).toBeNull();
  });
});

describe("matchAcceptLanguage", () => {
  it("respects q-order", () => {
    expect(matchAcceptLanguage("en;q=0.5, pt-BR;q=0.9")).toBe("pt-BR");
    expect(matchAcceptLanguage("ru, de;q=0.8, fr;q=0.7")).toBe("de");
  });
  it("keeps header order for equal q and skips q=0", () => {
    expect(matchAcceptLanguage("es-MX, fr")).toBe("es");
    expect(matchAcceptLanguage("de;q=0, fr;q=0.1")).toBe("fr");
  });
  it("returns null when nothing matches", () => {
    expect(matchAcceptLanguage("ru, ko")).toBeNull();
    expect(matchAcceptLanguage(null)).toBeNull();
  });
});
