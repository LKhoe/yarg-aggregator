import { describe, expect, it } from "vitest";
import { songKey } from "./normalize";
import { planRekey, type StoredSong } from "./rekey";

let n = 0;
function song(title: string, artistName: string, extra: Partial<StoredSong> = {}): StoredSong {
  n++;
  return {
    id: `s${n}`,
    key: songKey(title, artistName),
    title,
    artistName,
    instruments: 4,
    year: null,
    albumId: null,
    genreId: null,
    albumImageUrl: null,
    vocalParts: null,
    createdAt: new Date(n * 1000),
    ...extra,
  };
}

describe("planRekey", () => {
  it("merges songs that share a key and changes nothing else", () => {
    const a = song("Song (Live)", "Band");
    const b = song("Song", "Band");
    const plan = planRekey([a, b]);
    expect(plan.merges).toHaveLength(1);
    expect(plan.merges[0]).toMatchObject({ keepId: a.id, loserIds: [b.id], reason: "key" });
    expect(plan.titleUpdates).toEqual([]);
    expect(plan.keyUpdates).toEqual([]);
  });

  it("folds a lossy title into the clean song of the same artist and keeps the clean spelling", () => {
    // The lossy one has more instruments, so it is the row kept
    const lossy = song("N?o Deixo N?o", "Mano Walter", { instruments: 5 });
    const clean = song("Não Deixo Não", "Mano Walter");
    const plan = planRekey([lossy, clean]);
    expect(plan.merges).toEqual([
      expect.objectContaining({ keepId: lossy.id, loserIds: [clean.id], reason: "lossy" }),
    ]);
    expect(plan.titleUpdates).toEqual([{ id: lossy.id, title: "Não Deixo Não" }]);
    expect(plan.keyUpdates).toEqual([{ id: lossy.id, key: songKey("Não Deixo Não", "Mano Walter") }]);
  });

  it("works with U+FFFD and with the clean song kept", () => {
    const lossy = song("Rinc�n Yucateco", "Porter");
    const clean = song("Rincón Yucateco", "Porter", { instruments: 5 });
    const plan = planRekey([lossy, clean]);
    expect(plan.merges[0]).toMatchObject({ keepId: clean.id, loserIds: [lossy.id], reason: "lossy" });
    expect(plan.titleUpdates).toEqual([]);
    expect(plan.keyUpdates).toEqual([]);
  });

  it("leaves lossy titles alone without a single match of the same artist", () => {
    const other = song("Não Deixo Não", "Another Artist");
    const lossy = song("N?o Deixo N?o", "Mano Walter");
    expect(planRekey([other, lossy])).toEqual({ merges: [], keyUpdates: [], titleUpdates: [] });

    const a = song("Caf? Song", "Band");
    const b = song("Café Song", "Band");
    const c = song("Cafè Song", "Band");
    // b and c share a key (accents are ignored), so this is one match, not two
    expect(planRekey([a, b, c]).merges[0]).toMatchObject({ reason: "lossy", titles: ["Café Song", "Cafè Song", "Caf? Song"] });
  });

  it("never takes a title without the real question marks as the clean spelling", () => {
    // Same key already (punctuation is ignored); the kept title stays as it is
    const a = song("Do You Realize??", "The Flaming Lips", { instruments: 5 });
    const b = song("Do You Realize", "The Flaming Lips");
    const plan = planRekey([a, b]);
    expect(plan.merges[0]).toMatchObject({ keepId: a.id, reason: "key" });
    expect(plan.titleUpdates).toEqual([]);
  });
});
