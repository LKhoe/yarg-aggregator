import { describe, expect, it } from "vitest";
import { buildCopyScript, detectShell } from "./copy-commands";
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

describe("buildCopyScript", () => {
  it("writes a PowerShell script with literal paths and unique names", () => {
    const script = buildCopyScript(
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
    expect(script.split("\n")).toEqual([
      "$dest = Join-Path $HOME 'YARG Duplicates'",
      "New-Item -ItemType Directory -Force -Path $dest | Out-Null",
      "Copy-Item -LiteralPath 'C:\\Songs\\O''Brien [Live]' -Destination (Join-Path $dest 'O''Brien [Live]') -Recurse",
      "Copy-Item -LiteralPath 'C:\\Songs\\Pack 1\\Artist - Song' -Destination (Join-Path $dest 'Artist - Song') -Recurse",
      "Copy-Item -LiteralPath 'C:\\Songs\\Pack 2\\Artist - Song' -Destination (Join-Path $dest 'Artist - Song (2)') -Recurse",
    ]);
  });

  it("writes a POSIX script that quotes $ and single quotes safely", () => {
    const script = buildCopyScript(
      ["/Songs/a/It's $HOME.sng", "/Songs/b/it's $home.sng"],
      "posix",
      "YARG Duplicates",
    );
    expect(script.split("\n")).toEqual([
      `dest="$HOME"/'YARG Duplicates'`,
      'mkdir -p "$dest"',
      `cp -R '/Songs/a/It'\\''s $HOME.sng' "$dest"/'It'\\''s $HOME.sng'`,
      `cp -R '/Songs/b/it'\\''s $home.sng' "$dest"/'it'\\''s $home (2).sng'`,
    ]);
  });
});
