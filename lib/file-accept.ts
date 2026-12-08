/**
 * Matches files against an `<input accept>` string (".bin", "image/*", "application/x-sqlite3", ...),
 * so dropped files get the same filter the file picker applies.
 */

function tokens(accept: string): string[] {
  return accept
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** True when the file matches one of the tokens; an empty `accept` takes any file. */
export function matchesAccept(file: Pick<File, "name" | "type">, accept: string | undefined): boolean {
  const list = tokens(accept ?? "");
  if (list.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  return list.some((token) => {
    if (token.startsWith(".")) return name.endsWith(token) && name.length > token.length;
    if (!type) return false;
    if (token.endsWith("/*")) return type.startsWith(token.slice(0, -1));
    return type === token;
  });
}

export interface AcceptSplit<F> {
  accepted: F[];
  rejected: F[];
  /** Accepted files left out because the zone takes only one file. */
  extra: F[];
}

/** Splits dropped files into the ones the zone takes and the ones it refuses. */
export function splitByAccept<F extends Pick<File, "name" | "type">>(
  files: Iterable<F>,
  accept: string | undefined,
  multiple: boolean,
): AcceptSplit<F> {
  const accepted: F[] = [];
  const rejected: F[] = [];
  for (const f of files) (matchesAccept(f, accept) ? accepted : rejected).push(f);
  if (multiple || accepted.length <= 1) return { accepted, rejected, extra: [] };
  return { accepted: accepted.slice(0, 1), rejected, extra: accepted.slice(1) };
}
