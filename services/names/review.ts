// Merge suggestions for manual review: level-5 collaboration spellings ("Jay-Z & Linkin Park" /
// "Jay-Z, Linkin Park") and lossy names with several possible matches. Never merged automatically.
// Pure: the caller loads the rows (one per name_key after the boot-time merge).

import { collabKey, lossyPattern, nameKey, spellingScore } from "./name-key";
import type { NameRow } from "./merge-plan";

export interface ReviewMember {
  id: string;
  name: string;
  songs: number;
}

export interface ReviewSuggestion {
  /** Stable id of the group (its sorted name keys), used to remember "ignore". */
  signature: string;
  reason: "collab" | "lossy";
  /** Most songs first: the default merge target. */
  members: ReviewMember[];
}

export const signatureOf = (keys: string[]) => [...new Set(keys)].sort().join("\n");

export function buildSuggestions(rows: NameRow[], ignored: Set<string> = new Set()): ReviewSuggestion[] {
  const keyed = rows.map((r) => ({ ...r, key: r.nameKey ?? nameKey(r.name) }));
  const out: ReviewSuggestion[] = [];
  const toMember = (r: (typeof keyed)[number]): ReviewMember => ({ id: r.id, name: r.name, songs: r.songs });
  const push = (reason: ReviewSuggestion["reason"], members: typeof keyed) => {
    if (new Set(members.map((m) => m.key)).size < 2) return;
    const signature = signatureOf(members.map((m) => m.key));
    if (ignored.has(signature) || out.some((s) => s.signature === signature)) return;
    const sorted = [...members].sort((a, b) => b.songs - a.songs || a.name.localeCompare(b.name));
    out.push({ signature, reason, members: sorted.map(toMember) });
  };

  const byCollab = new Map<string, typeof keyed>();
  for (const r of keyed) {
    const k = collabKey(r.name);
    const list = byCollab.get(k);
    if (list) list.push(r);
    else byCollab.set(k, [r]);
  }
  for (const members of byCollab.values()) push("collab", members);

  for (const r of keyed) {
    if (spellingScore(r.name) >= 6) continue;
    const pattern = lossyPattern(r.name);
    if (!pattern) continue;
    const candidates = keyed.filter((c) => c.id !== r.id && spellingScore(c.name) >= 6 && pattern.test(c.key));
    if (candidates.length > 1) push("lossy", [r, ...candidates]);
  }

  return out.sort((a, b) => sum(b) - sum(a));
}

const sum = (s: ReviewSuggestion) => s.members.reduce((n, m) => n + m.songs, 0);
