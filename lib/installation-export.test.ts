import { describe, expect, it } from "vitest";
import { exportFileName, songsToTxt } from "./installation-export";

describe("songsToTxt", () => {
  it("writes one sorted 'Artist - Title' line per song", () => {
    expect(
      songsToTxt([
        { artistName: "Toto", title: "Africa" },
        { artistName: "Bon Jovi", title: "Livin' on a Prayer" },
        { artistName: "bon jovi", title: "Always" },
      ]),
    ).toBe("bon jovi - Always\nBon Jovi - Livin' on a Prayer\nToto - Africa\n");
  });

  it("collapses whitespace and drops duplicate lines", () => {
    expect(
      songsToTxt([
        { artistName: " Heart ", title: "Kick\nIt  Out" },
        { artistName: "Heart", title: "Kick It Out" },
      ]),
    ).toBe("Heart - Kick It Out\n");
  });

  it("returns an empty string for no songs", () => {
    expect(songsToTxt([])).toBe("");
  });
});

describe("exportFileName", () => {
  it("keeps only safe characters", () => {
    expect(exportFileName("PC da Sala / Ação")).toBe("PC-da-Sala-Acao-songs.txt");
    expect(exportFileName("../..")).toBe("installation-songs.txt");
  });
});
