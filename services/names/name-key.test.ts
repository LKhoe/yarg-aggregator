import { describe, expect, it } from "vitest";
import {
  canonicalName,
  collabKey,
  fixMojibake,
  hasLossyChars,
  lossyPattern,
  nameKey,
  pickWinner,
} from "./name-key";

// Spellings below were seen in the production database.
describe("fixMojibake", () => {
  it("repairs UTF-8 read as Latin-1 / Windows-1252", () => {
    expect(fixMojibake("QueensrÃ¿che")).toBe("Queensrÿche");
    expect(fixMojibake("Magnus 'SoulEye' PÃ¥lsson")).toBe("Magnus 'SoulEye' Pålsson");
    expect(fixMojibake("Folie Ã\u00a0 Deux")).toBe("Folie à Deux");
    expect(fixMojibake("Tutto Ã¨ Possibile")).toBe("Tutto è Possibile");
    expect(fixMojibake("Donâ€™t Stop")).toBe("Don’t Stop");
  });

  it("leaves correct text alone", () => {
    for (const s of ["Queensrÿche", "SÃO PAULO", "Motörhead", "ナナヲアカリ", "AC/DC", "Ã"]) {
      expect(fixMojibake(s)).toBe(s);
    }
  });
});

describe("canonicalName", () => {
  it("repairs, normalises to NFC and collapses whitespace", () => {
    expect(canonicalName("  Platero y TÃº ")).toBe("Platero y Tú");
    expect(canonicalName("Café   Tacvba")).toBe("Café Tacvba");
    expect(canonicalName("AC/DC")).toBe("AC/DC");
  });
});

describe("nameKey (levels 1–4, merged automatically)", () => {
  const same = (a: string, b: string) => expect(nameKey(a)).toBe(nameKey(b));
  const different = (a: string, b: string) => expect(nameKey(a)).not.toBe(nameKey(b));

  it("level 1: case and whitespace", () => {
    same("MercyMe", "MERCYME");
    same("Between the Buried and Me", "Between The Buried And Me");
  });

  it("level 2: mojibake", () => same("QueensrÃ¿che", "Queensrÿche"));

  it("level 3: Latin accents", () => {
    same("Queensryche", "Queensrÿche");
    same("José Madero", "Jose Madero");
    same("Maná", "Mana");
  });

  it("level 4: punctuation and separators", () => {
    same("Linkin Park/Slipknot/Eminem", "Linkin Park / Slipknot / Eminem");
    same("Blink 182", "blink-182");
    same("T.Rex", "T. Rex");
    same("Panic! At the Disco", "Panic at the Disco");
    same('"Weird Al" Yankovic', "Weird Al Yankovic");
    same("Pop/Rock", "Pop-Rock");
    same("Pop Rock", "Pop-Rock");
  });

  it("keeps collaboration separators apart (level 5)", () => {
    different("Jay-Z & Linkin Park", "Jay-Z, Linkin Park");
    different("Coheed & Cambria", "Coheed and Cambria");
  });

  it("does not drop meaningful characters", () => {
    different("が", "か"); // dakuten is not a Latin accent
    different("Live", "Love");
    expect(nameKey("ナナヲアカリ (Akari Nanawo)")).toBe("ナナヲアカリ akari nanawo");
    expect(nameKey("Live")).toBe("live");
  });

  it("is never empty", () => {
    expect(nameKey("!!!")).toBe("!!!");
    expect(nameKey("+++ (Crosses)")).toBe("+++ crosses");
  });

  it("is stable on canonical names", () => {
    for (const s of ["QueensrÃ¿che", "  A  /B ", "Café"]) {
      expect(nameKey(canonicalName(s))).toBe(nameKey(s));
    }
  });
});

describe("collabKey (level 5, review only)", () => {
  it("ignores the words that join collaborators", () => {
    expect(collabKey("Jay-Z & Linkin Park")).toBe(collabKey("Jay-Z, Linkin Park"));
    expect(collabKey("Coheed & Cambria")).toBe(collabKey("Coheed and Cambria"));
    expect(collabKey("Kevin Sherwood (Ft. Elena Siegman)")).toBe(collabKey("Kevin Sherwood, Elena Siegman"));
  });
});

describe("lossy names", () => {
  it("detects U+FFFD and ? inside a word", () => {
    expect(hasLossyChars("Mot�rhead")).toBe(true);
    expect(hasLossyChars("Los del R?o")).toBe(true);
    expect(hasLossyChars("Therapy?")).toBe(false);
    expect(hasLossyChars("Giraffes? Giraffes!")).toBe(false);
  });

  it("builds a pattern over name keys", () => {
    const p = lossyPattern("Mot�rhead")!;
    expect(p.test(nameKey("Motörhead"))).toBe(true);
    expect(p.test(nameKey("Motorhead"))).toBe(true);
    expect(p.test(nameKey("Mot rhead"))).toBe(false);
    expect(lossyPattern("??lvaro")).toBeNull(); // no letter before: not marked lossy
    expect(lossyPattern("Metallica")).toBeNull();
    expect(lossyPattern("La Factor?a")!.test(nameKey("La Factoría"))).toBe(true);
  });
});

describe("pickWinner", () => {
  it("keeps the row with most songs and shows the best common spelling", () => {
    const { keep, displayName } = pickWinner([
      { id: "a", name: "QueensrÃ¿che", songs: 4 },
      { id: "b", name: "Queensrÿche", songs: 45 },
      { id: "c", name: "Queensr�che", songs: 2 },
      { id: "d", name: "Queensryche", songs: 2 },
    ]);
    expect(keep.id).toBe("b");
    expect(displayName).toBe("Queensrÿche");
  });

  it("never shows a lossy or mojibake spelling when a clean one exists", () => {
    const { keep, displayName } = pickWinner([
      { id: "a", name: "M�neskin", songs: 9 },
      { id: "b", name: "Måneskin", songs: 1 },
    ]);
    expect(keep.id).toBe("a");
    expect(displayName).toBe("Måneskin");
  });

  it("prefers mixed case over ALL CAPS on a tie", () => {
    expect(pickWinner([{ id: "a", name: "MERCYME", songs: 1 }, { id: "b", name: "MercyMe", songs: 1 }]).displayName).toBe(
      "MercyMe",
    );
  });
});
