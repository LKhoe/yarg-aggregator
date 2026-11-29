import { FixedArray, FixedArrayStream } from "../../IO/FixedArray";
import {
  CacheReadStrings,
  SUPPORTED_CACHE_VERSIONS,
  formatCacheVersion,
} from "./CacheReadStrings";
import { CacheLoopable } from "./CacheLoopable";
import { AbridgedFileInfo } from "../../IO/AbridgedFileInfo";
import { SongEntry } from "../Entries/SongEntry";
import { SngEntry } from "../Entries/SngEntry";
import {
  QuickCONMods,
  PackedRBCONEntry,
  UnpackedRBCONEntry,
  PackedRBProUpgrade,
  UnpackedRBProUpgrade,
  CONFileListing,
} from "../Entries/EntrySkeletons";
import { UnpackedIniEntry } from "../Entries/UnpackedIniEntry";

export class ScanProgressTracker {
  public Stage: number = 0;
  public Count: number = 0;
  public NumScannedDirectories: number = 0;
  public BadSongCount: number = 0;
}

// Matches CONEntryGroup.CONEntryType in YARG.Core
export enum CONEntryType {
  PackedCONEntry = 0,
  UnpackedCONEntry = 1,
  UnpackedPKGEntry = 2,
}

export class CacheVersionError extends Error {
  public readonly found: string;
  public readonly expected: string;

  constructor(found: number) {
    const expected = SUPPORTED_CACHE_VERSIONS.map(formatCacheVersion).join(", ");
    super(
      `Unsupported song cache version ${formatCacheVersion(found)} (expected ${expected})`,
    );
    this.found = formatCacheVersion(found);
    this.expected = expected;
    this.name = "CacheVersionError";
  }
}

export class CacheHandler {
  private static _progress: ScanProgressTracker = new ScanProgressTracker();

  public cacheEntries: SongEntry[] = [];
  public cacheCONModifications: Map<string, QuickCONMods> = new Map();

  public static get Progress(): ScanProgressTracker {
    return this._progress;
  }

  public static async QuickScan(
    handler: CacheHandler,
    cacheLocation: File,
  ): Promise<boolean> {
    try {
      const cacheFile = await CacheHandler.LoadCacheToMemory(cacheLocation);
      if (cacheFile != null) {
        // _progress.Stage = ScanStage.LoadingCache;
        handler.Deserialize_Quick(cacheFile.data, cacheFile.version);
      }
    } catch (ex) {
      if (ex instanceof CacheVersionError) {
        throw ex;
      }
      console.error("Error occurred during quick cache file read!", ex);
    }

    if (handler.cacheEntries.length === 0) {
      return false;
    }

    return true;
  }

  private static async LoadCacheToMemory(
    cacheLocation: File,
  ): Promise<{ data: FixedArray; version: number } | null> {
    // File object - check if it exists and has content
    if (cacheLocation.size === 0) {
      console.log("Cache file is empty");
      return null;
    }

    // For File object, read as ArrayBuffer and convert to Buffer
    const arrayBuffer = await cacheLocation.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Check version
    // We need to read the first 4 bytes as int
    const view = new DataView(
      buffer.buffer,
      buffer.byteOffset,
      buffer.byteLength,
    );
    const version = view.getInt32(0, true);

    if (!SUPPORTED_CACHE_VERSIONS.includes(version)) {
      throw new CacheVersionError(version);
    }

    // Byte 4 is the "full directory playlists" flag. The game rescans when it
    // flips, but it only changes playlist names, so a read-only view ignores it.
    // Skip first 5 bytes
    const data = buffer.subarray(5);
    return { data: new FixedArray(data), version };
  }

  public Deserialize_Quick(data: FixedArray, version: number): void {
    const stream = data.ToValueStream();
    const strings = new CacheReadStrings(stream, version);

    for (const node of new CacheLoopable(stream)) {
      this.QuickReadUpdateDirectory(node.Slice);
    }

    for (const node of new CacheLoopable(stream)) {
      this.QuickReadUpgradeDirectory(node.Slice);
    }

    for (const node of new CacheLoopable(stream)) {
      this.QuickReadUpgradeCON(node.Slice);
    }

    for (const node of new CacheLoopable(stream)) {
      this.QuickReadIniDirectory(node.Slice, strings);
    }

    for (const node of new CacheLoopable(stream)) {
      this.QuickReadCONGroup(node.Slice, strings);
    }
  }

  private QuickReadUpdateDirectory(stream: FixedArrayStream): void {
    // Implementation matching CacheHandler.cs
    const root = AbridgedFileInfo.FromStream(stream);
    const count = stream.ReadInt32AsLittleEndian();
    for (let i = 0; i < count; i++) {
      const name = stream.ReadString();
      let midiLastWrite: bigint | undefined = undefined;
      if (stream.ReadBoolean()) {
        midiLastWrite = stream.ReadInt64AsLittleEndian();
      }

      const mods = this.GetQuickCONMods(name);
      // Lock handled by JS single thread
      if (
        !mods.UpdateDirectoryAndDtaLastWrite ||
        mods.UpdateDirectoryAndDtaLastWrite.LastWriteTime < root.LastWriteTime
      ) {
        mods.UpdateDirectoryAndDtaLastWrite = root;
        mods.UpdateMidi = midiLastWrite;
      }
    }
  }

  private QuickReadUpgradeDirectory(stream: FixedArrayStream): void {
    const root = AbridgedFileInfo.FromStream(stream);
    const count = stream.ReadInt32AsLittleEndian();
    for (let i = 0; i < count; i++) {
      const name = stream.ReadString();
      const midiLastWrite = stream.ReadInt64AsLittleEndian();

      const mods = this.GetQuickCONMods(name);
      if (
        !mods.Upgrade ||
        (mods.Upgrade as UnpackedRBProUpgrade).LastWriteTime < midiLastWrite
      ) {
        mods.Upgrade = new UnpackedRBProUpgrade(name, midiLastWrite, root);
      }
    }
  }

  private QuickReadUpgradeCON(stream: FixedArrayStream): void {
    const root = AbridgedFileInfo.FromStream(stream);
    const count = stream.ReadInt32AsLittleEndian();
    for (let i = 0; i < count; i++) {
      const name = stream.ReadString();
      const mods = this.GetQuickCONMods(name);
      // listings find etc.
      // Simplified logic:
      if (
        !mods.Upgrade ||
        (mods.Upgrade as PackedRBProUpgrade).LastWriteTime < root.LastWriteTime
      ) {
        mods.Upgrade = new PackedRBProUpgrade(null, root);
      }
    }
  }

  private QuickReadIniDirectory(
    stream: FixedArrayStream,
    strings: CacheReadStrings,
  ): void {
    const directory = stream.ReadString();
    const loop1 = new CacheLoopable(stream);
    for (const node of loop1) {
      const entry = UnpackedIniEntry.ForceDeserialize(
        directory,
        node.Slice,
        strings,
      );
      this.AddEntry(entry);
    }
    const loop2 = new CacheLoopable(stream);
    for (const node of loop2) {
      this.AddEntry(SngEntry.ForceDeserialize(directory, node.Slice, strings));
    }
  }

  private QuickReadCONGroup(
    stream: FixedArrayStream,
    strings: CacheReadStrings,
  ): void {
    const root = AbridgedFileInfo.FromStream(stream);
    const type: CONEntryType = stream.ReadInt32AsLittleEndian();

    let listings: CONFileListing[] | null = null;
    if (type === CONEntryType.PackedCONEntry) {
      listings = this.GetCacheCONListings(root.FullName);
    } else if (
      type !== CONEntryType.UnpackedCONEntry &&
      type !== CONEntryType.UnpackedPKGEntry
    ) {
      throw new Error(`Invalid CON entry type ${type} in cache!`);
    }

    const loop = new CacheLoopable(stream);
    for (const node of loop) {
      const name = node.Slice.ReadString();
      node.Slice.ReadByte(); // entry index, not needed

      // Unpacked PKG entries share the unpacked CON layout (subName, midi
      // last write, then the RBCON fields); only the file extensions differ.
      const entry =
        type === CONEntryType.PackedCONEntry
          ? PackedRBCONEntry.ForceDeserialize(
              listings,
              root,
              name,
              node.Slice,
              strings,
            )
          : UnpackedRBCONEntry.ForceDeserialize(
              root,
              name,
              node.Slice,
              strings,
            );

      const mods = this.cacheCONModifications.get(name);
      if (mods) {
        entry.UpdateInfo(
          mods.UpdateDirectoryAndDtaLastWrite,
          mods.UpdateMidi,
          mods.Upgrade,
        );
      }
      this.AddEntry(entry);
    }
  }

  private AddEntry(entry: SongEntry): void {
    this.cacheEntries.push(entry);
    CacheHandler._progress.Count++;
  }

  private GetQuickCONMods(name: string): QuickCONMods {
    let mods = this.cacheCONModifications.get(name);
    if (!mods) {
      mods = new QuickCONMods();
      this.cacheCONModifications.set(name, mods);
    }
    return mods;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- placeholder, keeps the original signature
  private GetCacheCONListings(filename: string): CONFileListing[] | null {
    // Placeholder
    return null;
  }
}
