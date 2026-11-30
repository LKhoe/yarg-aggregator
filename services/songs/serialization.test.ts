import { describe, expect, it, vi } from "vitest";
import type { InstalledSongRecord } from "@/services/cache-reader/deserializer";
import { serializeInstalledSong } from "./serialization";

// installed.ts pulls in the database module; only the pure conversion is imported
vi.mock("@/lib/db", () => ({ db: {} }));

const record: InstalledSongRecord = {
  title: "Song",
  artist: "Artist",
  album: "Album",
  genre: "Rock",
  year: 1999,
  charter: "Me",
  lengthMs: 1000,
  location: "/songs/x",
  hash: "ab",
  kind: "sng",
  instruments: { guitar: 3, bass: null, drums: 0, keys: null, vocals: 2 },
  vocalParts: 1,
};

describe("upload round trip", () => {
  it("sends only import fields and converts back to ProviderMusic", async () => {
    const { uploadedSongToProviderMusic } = await import("./installed");
    const wire = JSON.parse(JSON.stringify(serializeInstalledSong(record)));
    expect(wire).not.toHaveProperty("location");
    expect(wire).not.toHaveProperty("hash");

    expect(uploadedSongToProviderMusic(wire)).toMatchObject({
      name: "Song",
      artist: "Artist",
      album: "Album",
      genre: "Rock",
      year: 1999,
      charter: "Me",
      vocalParts: 1,
      instruments: record.instruments,
    });
  });

  it("still accepts the legacy metadata/parts shape", async () => {
    const { uploadedSongToProviderMusic } = await import("./installed");
    const absent = { Intensity: -1 };
    const legacy = {
      metadata: {
        Name: "Old",
        Artist: "Shape",
        Album: "",
        Genre: "",
        Year: "2005",
        Charter: "",
      },
      parts: {
        FiveFretGuitar: absent,
        FiveFretBass: absent,
        SixFretGuitar: { Intensity: 4 },
        SixFretBass: absent,
        FourLaneDrums: absent,
        FiveLaneDrums: absent,
        ProDrums: absent,
        Keys: absent,
        ProKeys: absent,
        LeadVocals: absent,
        HarmonyVocals: { Intensity: 1 },
      },
    };
    expect(uploadedSongToProviderMusic(legacy)).toMatchObject({
      name: "Old",
      album: null,
      year: 2005,
      vocalParts: 2,
      instruments: { guitar: 4, bass: null, vocals: 1 },
    });
  });

  it("returns null for malformed entries", async () => {
    const { uploadedSongToProviderMusic } = await import("./installed");
    expect(uploadedSongToProviderMusic(null as never)).toBeNull();
    expect(
      uploadedSongToProviderMusic({ metadata: {}, parts: {} } as never),
    ).toBeNull();
  });
});
