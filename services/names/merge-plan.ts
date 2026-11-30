// Plans the automatic merge of equivalent artist/album/genre rows (levels 1–4 of `nameKey`, plus lossy
// names with a single possible match). Pure: the caller loads the rows and applies the plan.

import { lossyPattern, nameKey, pickWinner, spellingScore, type NameCandidate } from "./name-key";

export interface NameRow extends NameCandidate {
  /** Stored name_key (null before the first backfill). */
  nameKey: string | null;
}

export interface MergeGroup {
  key: string;
  keepId: string;
  displayName: string;
  /** Rows folded into keepId (their songs move there, then they are deleted). */
  mergeIds: string[];
  /** Every spelling in the group, with its song count (for the report). */
  names: { name: string; songs: number }[];
  /** "key" = same nameKey; "lossy" = a name with lost characters matched exactly one other key. */
  reason: "key" | "lossy";
}

export interface MergePlan {
  groups: MergeGroup[];
  /** Kept rows whose stored name or name_key must change. */
  updates: { id: string; name: string; nameKey: string; renamed: boolean }[];
  /** Lossy keys merged into another key: saved as aliases so later fetches land on the same row. */
  aliases: { aliasKey: string; targetKey: string }[];
  /** Lossy names that match several keys: left alone, shown for review. */
  ambiguous: { name: string; candidates: string[] }[];
}

/**
 * @param aliases alias key → target key (manual decisions); applied before grouping.
 */
export function planMerge(rows: NameRow[], aliases: Map<string, string> = new Map()): MergePlan {
  const byKey = new Map<string, NameRow[]>();
  for (const row of rows) {
    const own = nameKey(row.name);
    const key = aliases.get(own) ?? own;
    const list = byKey.get(key);
    if (list) list.push(row);
    else byKey.set(key, [row]);
  }

  // Lossy groups ("Mot�rhead") join the single clean key their pattern matches.
  const ambiguous: MergePlan["ambiguous"] = [];
  const cleanKeys = [...byKey.keys()].filter((k) => !byKey.get(k)!.every((r) => spellingScore(r.name) < 6));
  const lossyInto = new Map<string, string>();
  for (const [key, members] of byKey) {
    if (!members.every((r) => spellingScore(r.name) < 6)) continue;
    const pattern = members.map((r) => lossyPattern(r.name)).find((p) => p !== null);
    if (!pattern) continue;
    const candidates = cleanKeys.filter((k) => k !== key && pattern.test(k));
    if (candidates.length === 1) lossyInto.set(key, candidates[0]);
    else if (candidates.length > 1) {
      ambiguous.push({
        name: members[0].name,
        candidates: candidates.map((k) => pickWinner(byKey.get(k)!).displayName),
      });
    }
  }
  for (const [from, to] of lossyInto) {
    byKey.get(to)!.push(...byKey.get(from)!);
    byKey.delete(from);
  }

  const lossyTargets = new Set(lossyInto.values());
  const groups: MergeGroup[] = [];
  const updates: MergePlan["updates"] = [];
  for (const [key, members] of byKey) {
    const { keep, displayName } = pickWinner(members);
    if (members.length > 1) {
      groups.push({
        key,
        keepId: keep.id,
        displayName,
        mergeIds: members.filter((m) => m.id !== keep.id).map((m) => m.id),
        names: members.map((m) => ({ name: m.name, songs: m.songs })),
        reason: lossyTargets.has(key) ? "lossy" : "key",
      });
    }
    if (keep.name !== displayName || keep.nameKey !== key) {
      updates.push({ id: keep.id, name: displayName, nameKey: key, renamed: keep.name !== displayName });
    }
  }

  const newAliases = [...lossyInto].map(([aliasKey, targetKey]) => ({ aliasKey, targetKey }));
  return { groups, updates, aliases: newAliases, ambiguous };
}
