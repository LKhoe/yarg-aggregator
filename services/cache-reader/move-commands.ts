import { isWindowsPath } from "./Song/Entries/IniSubEntry";

// =============================================================================
// Terminal commands that move the songs listed by the cache reader (duplicates,
// songs with few instruments, same title by other artists) out of the song
// library into one folder under the user's home, where they can be reviewed and
// deleted or put back. Nothing is deleted: a song whose destination already
// exists, or that is gone, is skipped with a warning, so running twice is safe.
// =============================================================================

/** PowerShell on Windows; sh/bash/zsh on macOS and Linux */
export type MoveShell = "powershell" | "posix";

/** The shell that fits the paths: a cache written on Windows has `C:\…` paths */
export function detectShell(paths: string[]): MoveShell {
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

export interface MoveScript {
  script: string;
  /** Songs the script moves */
  count: number;
}

/**
 * A script that creates `~/<folderName>` and moves every path into it.
 * Empty and repeated paths are dropped (several CON songs share one file).
 */
export function buildMoveScript(
  paths: string[],
  shell: MoveShell,
  folderName: string,
): MoveScript {
  const sources = [...new Set(paths.filter((p) => p.trim() !== ""))].sort(
    (a, b) => a.localeCompare(b),
  );
  const names = destinationNames(sources);

  if (shell === "powershell") {
    // Move-Item can't move a folder to another drive: copy, then delete the source
    // only if the copy succeeded (-ErrorAction Stop ends the call before Remove-Item)
    const lines = [
      `$dest = Join-Path $HOME ${psQuote(folderName)}`,
      "New-Item -ItemType Directory -Force -Path $dest | Out-Null",
      "function Move-Song($src, $name) { $to = Join-Path $dest $name; " +
        'if (-not (Test-Path -LiteralPath $src)) { Write-Warning "Not found: $src" } ' +
        'elseif (Test-Path -LiteralPath $to) { Write-Warning "Already exists: $to" } ' +
        "else { try { Move-Item -LiteralPath $src -Destination $to -ErrorAction Stop } " +
        "catch { Copy-Item -LiteralPath $src -Destination $to -Recurse -ErrorAction Stop; " +
        "Remove-Item -LiteralPath $src -Recurse -Force } } }",
      ...sources.map(
        (src, i) =>
          `Move-Song ${psQuote(src.replace(/\//g, "\\"))} ${psQuote(names[i])}`,
      ),
    ];
    return { script: lines.join("\n") + "\n", count: sources.length };
  }

  const lines = [
    `dest="$HOME"/${shQuote(folderName)}`,
    'mkdir -p "$dest"',
    'move_song() { if [ ! -e "$1" ]; then echo "Not found: $1" >&2; ' +
      'elif [ -e "$dest/$2" ]; then echo "Already exists: $dest/$2" >&2; ' +
      'else mv "$1" "$dest/$2"; fi; }',
    ...sources.map((src, i) => `move_song ${shQuote(src)} ${shQuote(names[i])}`),
  ];
  return { script: lines.join("\n") + "\n", count: sources.length };
}
