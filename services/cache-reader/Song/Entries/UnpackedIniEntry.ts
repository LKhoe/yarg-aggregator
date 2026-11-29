import { FixedArrayStream } from "../../IO/FixedArray";
import {
  CACHE_VERSION_26_10_28,
  CacheReadStrings,
} from "../Cache/CacheReadStrings";
import { AbridgedFileInfo } from "../../IO/AbridgedFileInfo";
import {
  CHART_FILE_TYPES,
  ChartFormat,
  IniSubEntry,
  chartFormatFromIndex,
  joinCachePath,
} from "./IniSubEntry";

export { ChartFormat };

export class UnpackedIniEntry extends IniSubEntry {
  public Directory: string;
  public ChartLastWrite: Date;
  public IniLastWrite?: Date;
  public Format: ChartFormat;
  public ChartFileName: string;
  // UltraStar only: the duet file merged into this entry ("" when none)
  public HarmonyChartFileName: string = "";

  constructor(
    directory: string,
    chartLastWrite: Date,
    iniLastWrite: Date | undefined,
    format: ChartFormat,
    chartFileName: string = CHART_FILE_TYPES[format].Filename,
  ) {
    super();
    this.ChartFileName = chartFileName;
    this.Directory = directory;
    this.ChartLastWrite = chartLastWrite;
    this.IniLastWrite = iniLastWrite || undefined;
    this.Format = format;
  }

  public static ForceDeserialize(
    baseDirectory: string,
    stream: FixedArrayStream,
    strings: CacheReadStrings,
  ): UnpackedIniEntry {
    const directory = joinCachePath(baseDirectory, stream.ReadString());
    const format = chartFormatFromIndex(stream.ReadByte());
    const v2610 = strings.Version >= CACHE_VERSION_26_10_28;
    // v0.15 always used notes.<ext>; 26_10_28 stores the real file name
    const chartFileName = v2610
      ? stream.ReadString()
      : CHART_FILE_TYPES[format].Filename;

    const chartLastWrite = AbridgedFileInfo.DateTimeFromBinary(
      stream.ReadInt64AsLittleEndian(),
    );

    let iniLastWrite: Date | undefined = undefined;
    if (stream.ReadBoolean()) {
      iniLastWrite = AbridgedFileInfo.DateTimeFromBinary(
        stream.ReadInt64AsLittleEndian(),
      );
    }

    let harmonyChartFileName = "";
    if (v2610 && format === ChartFormat.UltraStar) {
      harmonyChartFileName = stream.ReadString();
      if (harmonyChartFileName.length > 0) {
        stream.ReadInt64AsLittleEndian(); // duet chart last write
      }
      stream.ReadInt64AsLittleEndian(); // directory last write
    }

    const entry = new UnpackedIniEntry(
      directory,
      chartLastWrite,
      iniLastWrite,
      format,
      chartFileName,
    );
    entry.HarmonyChartFileName = harmonyChartFileName;
    entry.Deserialize(stream, strings);
    return entry;
  }
}
