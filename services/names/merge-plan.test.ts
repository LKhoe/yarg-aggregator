import { describe, expect, it } from "vitest";
import { planMerge, type NameRow } from "./merge-plan";
import { nameKey } from "./name-key";

let n = 0;
const row = (name: string, songs: number, stored: string | null = null): NameRow => ({
  id: `id${++n}`,
  name,
  songs,
  nameKey: stored,
});

describe("planMerge", () => {
  it("merges levels 1–4 into the row with most songs and backfills name_key", () => {
    const rows = [
      row("Queensrÿche", 45),
      row("QueensrÃ¿che", 4),
      row("Queensryche", 2),
      row("MercyMe", 1),
      row("MERCYME", 1),
      row("Linkin Park/Slipknot/Eminem", 1),
      row("Linkin Park / Slipknot / Eminem", 1),
      row("Metallica", 10),
    ];
    const plan = planMerge(rows);
    expect(plan.groups).toHaveLength(3);
    const q = plan.groups.find((g) => g.key === "queensryche")!;
    expect(q.keepId).toBe(rows[0].id);
    expect(q.mergeIds.sort()).toEqual([rows[1].id, rows[2].id].sort());
    expect(q.displayName).toBe("Queensrÿche");
    // every kept row gets its key (none was stored yet)
    expect(plan.updates.map((u) => u.nameKey).sort()).toEqual(
      ["queensryche", "mercyme", nameKey("Linkin Park/Slipknot/Eminem"), "metallica"].sort(),
    );
  });

  it("does not merge level 5 (collaborations)", () => {
    const plan = planMerge([row("Jay-Z & Linkin Park", 1, "jay z & linkin park"), row("Jay-Z, Linkin Park", 1, "jay z, linkin park")]);
    expect(plan.groups).toHaveLength(0);
    expect(plan.updates).toHaveLength(0);
  });

  it("is idempotent: an already merged table yields an empty plan", () => {
    const plan = planMerge([row("Queensrÿche", 53, "queensryche"), row("Metallica", 10, "metallica")]);
    expect(plan).toEqual({ groups: [], updates: [], aliases: [], ambiguous: [] });
  });

  it("joins a lossy name to its single match and records an alias", () => {
    const rows = [row("Motörhead", 30), row("Motorhead", 3), row("Mot�rhead", 1), row("Mot?rhead", 0)];
    const plan = planMerge(rows);
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({ key: "motorhead", keepId: rows[0].id, reason: "lossy", displayName: "Motörhead" });
    expect(plan.groups[0].mergeIds).toHaveLength(3);
    expect(plan.aliases).toEqual([{ aliasKey: nameKey("Mot�rhead"), targetKey: "motorhead" }]);
  });

  it("leaves a lossy name with several matches for review", () => {
    const plan = planMerge([row("Man�", 1), row("Maná", 12), row("Mane", 3)]);
    expect(plan.groups).toHaveLength(0);
    expect(plan.ambiguous).toEqual([{ name: "Man�", candidates: ["Maná", "Mane"] }]);
  });

  it("applies manual aliases", () => {
    const rows = [row("Coheed and Cambria", 89, "coheed and cambria"), row("Coheed & Cambria", 1, "coheed & cambria")];
    const plan = planMerge(rows, new Map([["coheed & cambria", "coheed and cambria"]]));
    expect(plan.groups).toHaveLength(1);
    expect(plan.groups[0]).toMatchObject({ keepId: rows[0].id, mergeIds: [rows[1].id], displayName: "Coheed and Cambria" });
    expect(plan.updates).toHaveLength(0);
  });
});
