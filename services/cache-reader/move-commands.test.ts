import { describe, expect, it } from "vitest";
import { buildMoveScript, detectShell } from "./move-commands";
import { joinCachePath } from "./Song/Entries/IniSubEntry";

describe("joinCachePath", () => {
  it("uses backslashes throughout for a Windows base folder", () => {
    expect(
      joinCachePath(
        "C:\\Users\\leona\\OneDrive\\Documentos",
        "YARG Songs/Avulsos/Tears For Fears - Everybody Wants to Rule the World",
      ),
    ).toBe(
      "C:\\Users\\leona\\OneDrive\\Documentos\\YARG Songs\\Avulsos\\Tears For Fears - Everybody Wants to Rule the World",
    );
    expect(joinCachePath("C:\\Songs\\", "\\A\\B")).toBe("C:\\Songs\\A\\B");
    expect(joinCachePath("D:/Songs", "A/B.sng")).toBe("D:\\Songs\\A\\B.sng");
  });

  it("keeps the leading double backslash of a network share", () => {
    expect(joinCachePath("\\\\nas\\yarg", "Rock\\Song")).toBe(
      "\\\\nas\\yarg\\Rock\\Song",
    );
  });

  it("keeps forward slashes for macOS and Linux paths", () => {
    expect(joinCachePath("/home/me/Songs/", "/Rock/Song")).toBe(
      "/home/me/Songs/Rock/Song",
    );
  });
});

describe("detectShell", () => {
  it("picks PowerShell for Windows paths and sh otherwise", () => {
    expect(detectShell(["C:\\Songs\\A"])).toBe("powershell");
    expect(detectShell(["/Users/me/Songs/A"])).toBe("posix");
    expect(detectShell([])).toBe("posix");
  });
});

describe("buildMoveScript", () => {
  it("writes a PowerShell script with literal paths and unique names", () => {
    const { script, count } = buildMoveScript(
      [
        "C:\\Songs\\Pack 2\\Artist - Song",
        "C:\\Songs\\Pack 1\\Artist - Song",
        "C:\\Songs/O'Brien [Live]",
        "C:\\Songs\\Pack 1\\Artist - Song",
        "",
      ],
      "powershell",
      "YARG Duplicates",
    );
    const lines = script.trimEnd().split("\n");
    expect(script.endsWith("\n")).toBe(true); // the last line runs on paste
    expect(count).toBe(3);
    expect(lines.slice(0, 2)).toEqual([
      "$dest = Join-Path $HOME 'YARG Duplicates'",
      "New-Item -ItemType Directory -Force -Path $dest | Out-Null",
    ]);
    expect(lines[2]).toMatch(/^function Move-Song\(\$src, \$name\) \{/);
    // never overwrites, and only deletes the source after a successful copy
    expect(lines[2]).toContain("elseif (Test-Path -LiteralPath $to)");
    expect(lines[2]).toContain(
      "Copy-Item -LiteralPath $src -Destination $to -Recurse -ErrorAction Stop; Remove-Item",
    );
    expect(lines.slice(3)).toEqual([
      "Move-Song 'C:\\Songs\\O''Brien [Live]' 'O''Brien [Live]'",
      "Move-Song 'C:\\Songs\\Pack 1\\Artist - Song' 'Artist - Song'",
      "Move-Song 'C:\\Songs\\Pack 2\\Artist - Song' 'Artist - Song (2)'",
    ]);
  });

  it("writes a POSIX script that quotes $ and single quotes safely", () => {
    const { script, count } = buildMoveScript(
      ["/Songs/a/It's $HOME.sng", "/Songs/b/it's $home.sng"],
      "posix",
      "YARG Duplicates",
    );
    const lines = script.trimEnd().split("\n");
    expect(script.endsWith("\n")).toBe(true); // the last line runs on paste
    expect(count).toBe(2);
    expect(lines.slice(0, 2)).toEqual([
      `dest="$HOME"/'YARG Duplicates'`,
      'mkdir -p "$dest"',
    ]);
    expect(lines[2]).toMatch(/^move_song\(\) \{/);
    expect(lines.slice(3)).toEqual([
      `move_song '/Songs/a/It'\\''s $HOME.sng' 'It'\\''s $HOME.sng'`,
      `move_song '/Songs/b/it'\\''s $home.sng' 'it'\\''s $home (2).sng'`,
    ]);
  });
});
