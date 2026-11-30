import { describe, expect, it } from "vitest";
import { artistKeyPart, songKey, titleKey } from "./normalize";

describe("titleKey", () => {
  it("drops accents, case, punctuation and bracketed text", () => {
    expect(titleKey("Café  Tacvba!")).toBe("cafe tacvba");
    expect(titleKey("Song (Remastered) [2011]")).toBe("song");
    expect(titleKey("Stay With Me 【真夜中のドア】")).toBe("stay with me");
  });

  it("drops featured artists and dash version suffixes", () => {
    expect(titleKey("Hello feat. Someone")).toBe("hello");
    expect(titleKey("Hello ft. Someone")).toBe("hello");
    expect(titleKey("Hello - Radio Edit")).toBe("hello");
    expect(titleKey("Lightning Crashes - Live")).toBe("lightning crashes");
    expect(titleKey("Nunca Es Suficiente ft. Natalia Lafourcade (Live)")).toBe("nunca es suficiente");
    expect(titleKey("Hello (Live at Wembley)")).toBe("hello");
  });

  // Alternative charts were stored as their own songs by the old key; keep them apart.
  it("keeps the words before a version word", () => {
    expect(titleKey("Song 2 (RB3 Version)")).toBe("song 2 rb3");
    expect(titleKey("Mony Mony (NHL 12 mix)")).toBe("mony mony nhl 12");
    expect(titleKey("White Knuckles - The Big Robot Remix")).toBe("white knuckles the big robot");
    expect(titleKey("Prove - Japanese version")).toBe("prove japanese");
    expect(titleKey("Song - Part 2")).toBe("song part 2");
  });

  // These titles were cut short by the old key, so different songs could share one.
  it("keeps words that only look like suffixes", () => {
    expect(titleKey("Be With You")).toBe("be with you");
    expect(titleKey("Live Forever")).toBe("live forever");
    expect(titleKey("Fell in Love with a Zombie")).toBe("fell in love with a zombie");
    expect(titleKey("Mix Tape")).toBe("mix tape");
    expect(titleKey("Feat of Strength")).toBe("feat of strength");
  });

  it("keeps non-Latin titles", () => {
    expect(titleKey("Аз съм")).toBe("аз съм");
    expect(titleKey("明日の私に幸あれ (Good luck to me tomorrow)")).toBe("明日の私に幸あれ");
    expect(titleKey("Аз съм")).not.toBe(titleKey("Друга песен"));
  });

  it("repairs mojibake and treats & as 'and'", () => {
    expect(titleKey("Tutto Ã¨ Possibile")).toBe(titleKey("Tutto è Possibile"));
    expect(titleKey("Rock & Roll")).toBe("rock and roll");
    expect(titleKey("Houkago Di(e)stra(u)ction")).toBe("houkago distraction");
  });

  it("is never empty", () => {
    expect(titleKey("!!!")).toBe("!!!");
    expect(titleKey("(Untitled)")).toBe("untitled");
  });
});

describe("artistKeyPart", () => {
  it("drops brackets, featured artists, accents, punctuation and case", () => {
    expect(artistKeyPart("Simon & Garfunkel")).toBe("simon and garfunkel");
    expect(artistKeyPart("Adele feat. Someone")).toBe("adele");
    expect(artistKeyPart("dj TAKA feat.AiMEE")).toBe("dj taka");
    expect(artistKeyPart("David Bowie (Wavegroup)")).toBe("david bowie");
    expect(artistKeyPart("ナナヲアカリ (Akari Nanawo)")).toBe("ナナヲアカリ");
  });

  // The old key emptied these names.
  it("keeps names that look like suffixes", () => {
    expect(artistKeyPart("Live")).toBe("live");
    expect(artistKeyPart("With Life in Mind")).toBe("with life in mind");
    expect(artistKeyPart("[fallingwithscissors]")).toBe("fallingwithscissors");
  });

  it("is the same for the spellings merged into one artist", () => {
    for (const [a, b] of [
      ["MercyMe", "MERCYME"],
      ["QueensrÃ¿che", "Queensryche"],
      ["Blink 182", "blink-182"],
      ["T.Rex", "T. Rex"],
      ["Linkin Park/Slipknot/Eminem", "Linkin Park / Slipknot / Eminem"],
    ]) {
      expect(artistKeyPart(a)).toBe(artistKeyPart(b));
    }
  });
});

describe("songKey", () => {
  it("is the same for the same song written differently", () => {
    expect(songKey("Hello (Live)", "ADELE")).toBe(songKey("hello", "Adele"));
    expect(songKey("Prophecy", "QueensrÃ¿che")).toBe(songKey("Prophecy", "Queensrÿche"));
  });
});
