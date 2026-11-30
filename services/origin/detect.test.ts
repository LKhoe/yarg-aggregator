import { describe, expect, it } from "vitest";
import { detectOrigin, portugueseScore, type OriginSong } from "./detect";

const songs = (titles: string[], genre: string | null = "Rock"): OriginSong[] =>
  titles.map((title) => ({ title, genre }));

describe("portugueseScore", () => {
  it.each([
    "Coração de Estudante",
    "Não Quero Dinheiro",
    "Eu Sei Que Vou Te Amar",
    "Sonho de Uma Noite de Verão",
    "Pais e Filhos",
    "Você Não Soube Me Amar",
    "Que País É Este",
    "Dançando e Se Acabando",
  ])("reads %s as Portuguese", (title) => {
    expect(portugueseScore(title)).toBeGreaterThanOrEqual(2);
  });

  it.each([
    "Livin' on a Prayer",
    "So What",
    "Do It Again",
    "No One Knows",
    "Unhappy Ending",
    "Corazón Espinado",
    "La Bamba",
    "Mi Gente",
    "¿Dónde Están Corazón?",
    "Canción del Mariachi",
    "Ti Amo",
    "Un Año de Amor",
    // false positives found in the real catalog
    "Ça m'énerve",
    "Mauvais Garçon",
    "Hãy Trao Cho Anh (feat. Snoop Dogg)",
    "Naked In Manhattan",
    "Halls of Valhalla",
    "Anhedonia",
  ])("does not read %s as Portuguese", (title) => {
    expect(portugueseScore(title)).toBeLessThan(2);
  });
});

describe("detectOrigin", () => {
  it("marks a genre that names Brazil", () => {
    expect(detectOrigin("Sepultura", songs(["Roots Bloody Roots", "Refuse/Resist"], "Brazilian Metal")).origin).toBe("br");
    expect(detectOrigin("Pitty", songs(["Admirável Chip Novo"], "MPB")).origin).toBe("br");
  });

  it("marks Portuguese text with a Brazilian style genre", () => {
    const r = detectOrigin("Zezé Di Camargo & Luciano", songs(["É o Amor", "No Dia em Que Saí de Casa", "Pão de Mel"], "Sertanejo"));
    expect(r.origin).toBe("br");
    expect(r.brazilianStyleGenres).toEqual(["Sertanejo"]);
  });

  it("sends Portuguese text without a Brazilian genre to review", () => {
    const r = detectOrigin("Legião Urbana", songs(["Tempo Perdido", "Pais e Filhos", "Que País É Este", "Será"]));
    expect(r.origin).toBe("pending");
    expect(r.examples).toContain("Pais e Filhos");
  });

  it("sends a Brazilian style genre without Portuguese text to review", () => {
    expect(detectOrigin("Stan Getz", songs(["The Girl from Ipanema", "Desafinado"], "Bossa Nova")).origin).toBe("pending");
  });

  it("never auto-marks a Portugal hint", () => {
    expect(detectOrigin("Amália Rodrigues", songs(["Barco Negro", "Estranha Forma de Vida"], "Fado")).origin).toBe("pending");
    expect(detectOrigin("Someone", songs(["Song"], "Portuguese Rock")).origin).toBeNull();
  });

  it("ignores one Portuguese-looking title among many English ones", () => {
    const titles = ["Black", "Alive", "Jeremy", "Even Flow", "Yellow Ledbetter", "Daughter", "Corduroy", "Sonho Meu"];
    expect(detectOrigin("Pearl Jam", songs(titles)).origin).toBeNull();
  });

  it("leaves Spanish and English artists alone", () => {
    expect(detectOrigin("Maná", songs(["Corazón Espinado", "Rayando el Sol", "En el Muelle de San Blas"], "Latin Rock")).origin).toBeNull();
    expect(detectOrigin("Bon Jovi", songs(["Livin' on a Prayer", "It's My Life"])).origin).toBeNull();
  });
});
