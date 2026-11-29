// Plain-text export of an installation's songs: one "Artist - Title" line per song.

export interface ExportableSong {
  title: string;
  artistName: string;
}

/** One "Artist - Title" line per song, sorted by artist then title, duplicates removed. */
export function songsToTxt(songs: ExportableSong[]): string {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const lines = [
    ...new Set(
      songs.map((s) => `${clean(s.artistName)} - ${clean(s.title)}`),
    ),
  ];
  lines.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

/** A safe .txt file name from the installation name. */
export function exportFileName(installationName: string): string {
  const base = installationName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return `${base || "installation"}-songs.txt`;
}
