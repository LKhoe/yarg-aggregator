import { describe, expect, it } from "vitest";
import type { InstalledSongRecord } from "./deserializer";
import { findSameTitleGroups } from "./same-title";

const song = (title: string, artist: string): InstalledSongRecord => ({
  title,
  artist,
  album: "",
  genre: "",
  year: null,
  charter: "",
  lengthMs: 0,
  location: `/songs/${artist} - ${title}`,
  hash: "",
  kind: "ini",
  instruments: { guitar: 1, bass: 1, drums: 1, keys: null, vocals: 1 },
  vocalParts: 1,
});

describe("findSameTitleGroups", () => {
  it("groups songs with the same title by different artists", () => {
    const groups = findSameTitleGroups([
      song("Hurt", "Nine Inch Nails"),
      song("Psycho Killer", "Talking Heads"),
      song("Hurt", "Johnny Cash"),
      song("hurt (Live)", "Johnny Cash"), // same artist: under the same entry
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe("Hurt");
    expect(groups[0].artists.map((a) => a.artist)).toEqual([
      "Nine Inch Nails",
      "Johnny Cash",
    ]);
    expect(groups[0].artists[1].songs.map((s) => s.index)).toEqual([2, 3]);
  });

  it("does not report one artist spelled two ways", () => {
    expect(
      findSameTitleGroups([
        song("Thunderstruck", "AC/DC"),
        song("Thunderstruck (Live)", "Ac/Dc"),
        song("Psycho Killer", "Talking Heads"),
        song("Psycho Killer", "Tälking Heads"),
      ]),
    ).toEqual([]);
  });

  it("leaves out songs without a title and sorts by title", () => {
    const groups = findSameTitleGroups([
      song("", "A"),
      song("", "B"),
      song("Zombie", "The Cranberries"),
      song("Zombie", "Bad Wolves"),
      song("Angel", "Aerosmith"),
      song("Angel", "Shaggy"),
    ]);
    expect(groups.map((g) => g.title)).toEqual(["Angel", "Zombie"]);
  });
});
