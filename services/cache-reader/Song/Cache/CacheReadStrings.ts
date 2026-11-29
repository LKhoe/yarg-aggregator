import { FixedArrayStream } from "../../IO/FixedArray";
import { CacheLoopable } from "./CacheLoopable";

// Song cache layouts this reader understands (CACHE_VERSION in YARG.Core, YY_MM_DD_RR).
// 26_04_28_00 is what YARG v0.15 writes; 26_10_28_00 is YARG.Core master (Nov 2026).
export const CACHE_VERSION_V0_15 = 26042800;
export const CACHE_VERSION_26_10_28 = 26102800;
export const SUPPORTED_CACHE_VERSIONS: readonly number[] = [
  CACHE_VERSION_V0_15,
  CACHE_VERSION_26_10_28,
];

export function formatCacheVersion(version: number): string {
  return String(version).padStart(8, "0").replace(/(\d\d)(?=\d)/g, "$1_");
}

export class CacheReadStrings {
  public static readonly NUM_CATEGORIES = 9;
  private categories: string[][] = new Array(CacheReadStrings.NUM_CATEGORIES);

  // Travels with the strings because every entry reader already receives them;
  // the entry layouts differ between cache versions.
  constructor(
    stream: FixedArrayStream,
    public readonly Version: number = CACHE_VERSION_V0_15,
  ) {
    const loopable = new CacheLoopable(stream, CacheReadStrings.NUM_CATEGORIES);

    for (const { Slice, Index } of loopable) {
      const count = Slice.ReadInt32();
      const strings = new Array<string>(count);
      for (let i = 0; i < count; i++) {
        strings[i] = Slice.ReadString();
      }
      this.categories[Index] = strings;
    }
  }

  public get Titles(): string[] {
    return this.categories[0];
  }
  public get Artists(): string[] {
    return this.categories[1];
  }
  public get Albums(): string[] {
    return this.categories[2];
  }
  public get Genres(): string[] {
    return this.categories[3];
  }
  public get Subgenres(): string[] {
    return this.categories[4];
  }
  public get Years(): string[] {
    return this.categories[5];
  }
  public get Charters(): string[] {
    return this.categories[6];
  }
  public get Playlists(): string[] {
    return this.categories[7];
  }
  public get Sources(): string[] {
    return this.categories[8];
  }
}
