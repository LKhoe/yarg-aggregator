import { isWindowsPath } from "./Song/Entries/IniSubEntry";

// =============================================================================
// Terminal commands that copy the songs listed by the cache reader (duplicates,
// songs with few instruments) into one folder under the user's home, so they can
// be reviewed or removed by hand. Copy only: nothing is moved or deleted.
// =============================================================================

/** PowerShell on Windows; sh/bash/zsh on macOS and Linux */
export type CopyShell = "powershell" | "posix";

/** The shell that fits the paths: a cache written on Windows has `C:\…` paths */
export function detectShell(paths: string[]): CopyShell {
  return paths.some(isWindowsPath) ? "powershell" : "posix";
}

/** Last path segment, for either separator */
function leafName(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? "song";
}

/**
 * One destination name per source: the folder/file name, with " (2)", " (3)", …
 * when two sources share it (compared case-insensitively, as Windows and macOS do).
 */
function destinationNames(paths: string[]): string[] {
  const used = new Set<string>();
  return paths.map((p) => {
    const leaf = leafName(p);
    const dot = leaf.lastIndexOf(".");
    // Keep the extension of files (.sng, CON files have none) after the counter
    const [stem, ext] =
      dot > 0 && /\.sng$/i.test(leaf)
        ? [leaf.slice(0, dot), leaf.slice(dot)]
        : [leaf, ""];
    let name = leaf;
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      name = `${stem} (${n})${ext}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

/** PowerShell single-quoted literal: no expansion, `'` doubled */
function psQuote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

/** POSIX single-quoted literal: no expansion, `'` closed, escaped and reopened */
function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * A script that creates `~/<folderName>` and copies every path into it.
 * Empty and repeated paths are dropped (several CON songs share one file).
 */
export function buildCopyScript(
  paths: string[],
  shell: CopyShell,
  folderName: string,
): string {
  const sources = [...new Set(paths.filter((p) => p.trim() !== ""))].sort(
    (a, b) => a.localeCompare(b),
  );
  const names = destinationNames(sources);

  if (shell === "powershell") {
    return [
      `$dest = Join-Path $HOME ${psQuote(folderName)}`,
      "New-Item -ItemType Directory -Force -Path $dest | Out-Null",
      ...sources.map(
        (src, i) =>
          `Copy-Item -LiteralPath ${psQuote(src.replace(/\//g, "\\"))} -Destination (Join-Path $dest ${psQuote(names[i])}) -Recurse`,
      ),
    ].join("\n");
  }

  return [
    `dest="$HOME"/${shQuote(folderName)}`,
    'mkdir -p "$dest"',
    ...sources.map(
      (src, i) => `cp -R ${shQuote(src)} "$dest"/${shQuote(names[i])}`,
    ),
  ].join("\n");
}
