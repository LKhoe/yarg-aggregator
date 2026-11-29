import { FixedArrayStream } from "../../IO/FixedArray";
import {
  CACHE_VERSION_26_10_28,
  CacheReadStrings,
} from "../Cache/CacheReadStrings";
import { AbridgedFileInfo } from "../../IO/AbridgedFileInfo";
import { AvailableParts } from "./AvailableParts";

export interface SongMetadata {
  Name: string;
  Artist: string;
  Album: string;
  Genre: string;
  Subgenre: string;
  Year: string;
  Charter: string;
  Playlist: string;
  Source: string;
  YargGuid: string;
  IsMaster: boolean;
  VideoLoop: boolean;
  AlbumTrack: number;
  PlaylistTrack: number;
  SongLength: bigint;
  SongOffset: bigint;
  SongRating: number;
  CleanVocals: boolean;
  PreviewStart: bigint;
  PreviewEnd: bigint;
  VideoStart: bigint;
  VideoEnd: bigint;
  VenueHint: string;
  VocalCharacterHint: string;
  // YARG.Core VocalGender: 0 Female, 1 Male, 2 Nonbinary, 3 Other, 4 Unspecified
  VocalGender: number;
  CoveredBy: string;
  LoadingPhrase: string;
  YearSecondary: string;
  ReleaseDate?: Date;
  LinkBandcamp: string;
  LinkBluesky: string;
  LinkFacebook: string;
  LinkInstagram: string;
  LinkNewgrounds: string;
  LinkSoundcloud: string;
  LinkSpotify: string;
  LinkTiktok: string;
  LinkTwitter: string;
  LinkOther: string;
  LinkYoutube: string;
  Location: string;
  // Credits
  CreditAlbumArtDesignedBy: string;
  CreditArrangedBy: string;
  CreditBackground: string;
  CreditComposedBy: string;
  CreditCourtesyOf: string;
  CreditEngineeredBy: string;
  CreditLicense: string;
  CreditMasteredBy: string;
  CreditMixedBy: string;
  CreditOther: string;
  CreditPerformedBy: string;
  CreditProducedBy: string;
  CreditPublishedBy: string;
  CreditWrittenBy: string;
  // Charter info
  CharterAudio: string;
  CharterBass: string;
  CharterBass6F: string;
  CharterDrums: string;
  CharterEliteDrums: string;
  CharterGuitar: string;
  CharterGuitar6F: string;
  CharterKeys: string;
  CharterLowerDiff: string;
  CharterProBass: string;
  CharterProKeys: string;
  CharterProGuitar: string;
  CharterRhythm: string;
  CharterRhythm6F: string;
  CharterVenue: string;
  CharterVocals: string;
}

export interface ParseSettings {
  HopoThreshold: bigint;
  SustainCutoffThreshold: bigint;
  OverdriveMidiNote: number;
}

export abstract class SongEntry {
  public _metadata: SongMetadata = {
    Name: "",
    Artist: "",
    Album: "",
    Genre: "",
    Subgenre: "",
    Year: "",
    Charter: "",
    Playlist: "",
    Source: "",
    YargGuid: "",
    IsMaster: false,
    VideoLoop: false,
    AlbumTrack: 0,
    PlaylistTrack: 0,
    SongLength: BigInt(0),
    SongOffset: BigInt(0),
    SongRating: 0,
    CleanVocals: false,
    PreviewStart: BigInt(0),
    PreviewEnd: BigInt(0),
    VideoStart: BigInt(0),
    VideoEnd: BigInt(0),
    VenueHint: "",
    VocalCharacterHint: "",
    VocalGender: 4,
    CoveredBy: "",
    LoadingPhrase: "",
    YearSecondary: "",
    ReleaseDate: undefined,
    LinkBandcamp: "",
    LinkBluesky: "",
    LinkFacebook: "",
    LinkInstagram: "",
    LinkNewgrounds: "",
    LinkSoundcloud: "",
    LinkSpotify: "",
    LinkTiktok: "",
    LinkTwitter: "",
    LinkOther: "",
    LinkYoutube: "",
    Location: "",
    CreditAlbumArtDesignedBy: "",
    CreditArrangedBy: "",
    CreditBackground: "",
    CreditComposedBy: "",
    CreditCourtesyOf: "",
    CreditEngineeredBy: "",
    CreditLicense: "",
    CreditMasteredBy: "",
    CreditMixedBy: "",
    CreditOther: "",
    CreditPerformedBy: "",
    CreditProducedBy: "",
    CreditPublishedBy: "",
    CreditWrittenBy: "",
    CharterAudio: "",
    CharterBass: "",
    CharterBass6F: "",
    CharterDrums: "",
    CharterEliteDrums: "",
    CharterGuitar: "",
    CharterGuitar6F: "",
    CharterKeys: "",
    CharterLowerDiff: "",
    CharterProBass: "",
    CharterProKeys: "",
    CharterProGuitar: "",
    CharterRhythm: "",
    CharterRhythm6F: "",
    CharterVenue: "",
    CharterVocals: "",
  };

  public _settings: ParseSettings = {
    HopoThreshold: BigInt(-1),
    SustainCutoffThreshold: BigInt(-1),
    OverdriveMidiNote: -1,
  };

  public _parts: AvailableParts = new AvailableParts();
  public _hash: Uint8Array = new Uint8Array(0);

  // Calculated sizes
  private static readonly HASH_SIZE = 20;
  private static readonly AVAILABLE_PARTS_SIZE = 42;

  protected Deserialize(
    stream: FixedArrayStream,
    strings: CacheReadStrings,
  ): void {
    // Fields added after YARG v0.15 (cache 26_10_28_00), read in YARG.Core's order
    const v2610 = strings.Version >= CACHE_VERSION_26_10_28;

    const hashStream = stream.Slice(SongEntry.HASH_SIZE);
    this._hash = hashStream.ToBuffer(); // Need to implement ToBuffer or just use internal buffer

    const partsStream = stream.Slice(SongEntry.AVAILABLE_PARTS_SIZE);
    this._parts = AvailableParts.FromBytes(partsStream.ToBuffer());

    this._metadata.Name = strings.Titles[stream.ReadInt32AsLittleEndian()]; // Assuming generic Read<int> is 4 bytes LE
    this._metadata.Artist = strings.Artists[stream.ReadInt32AsLittleEndian()];
    this._metadata.Album = strings.Albums[stream.ReadInt32AsLittleEndian()];
    this._metadata.Genre = strings.Genres[stream.ReadInt32AsLittleEndian()];
    this._metadata.Subgenre =
      strings.Subgenres[stream.ReadInt32AsLittleEndian()];
    this._metadata.Year = strings.Years[stream.ReadInt32AsLittleEndian()];
    this._metadata.Charter = strings.Charters[stream.ReadInt32AsLittleEndian()];
    this._metadata.Playlist =
      strings.Playlists[stream.ReadInt32AsLittleEndian()];
    this._metadata.Source = strings.Sources[stream.ReadInt32AsLittleEndian()];
    if (v2610) this._metadata.YargGuid = stream.ReadString();

    this._metadata.IsMaster = stream.ReadBoolean();
    this._metadata.VideoLoop = stream.ReadBoolean();

    this._metadata.AlbumTrack = stream.ReadInt32AsLittleEndian();
    this._metadata.PlaylistTrack = stream.ReadInt32AsLittleEndian();

    this._metadata.SongLength = stream.ReadInt64AsLittleEndian();
    this._metadata.SongOffset = stream.ReadInt64AsLittleEndian();
    // SongRating is uint, assuming 4 bytes
    this._metadata.SongRating = stream.ReadUInt32AsLittleEndian();
    if (v2610) this._metadata.CleanVocals = stream.ReadBoolean();

    this._metadata.PreviewStart = stream.ReadInt64AsLittleEndian();
    this._metadata.PreviewEnd = stream.ReadInt64AsLittleEndian();

    this._metadata.VideoStart = stream.ReadInt64AsLittleEndian();
    this._metadata.VideoEnd = stream.ReadInt64AsLittleEndian();

    if (v2610) {
      this._metadata.VenueHint = stream.ReadString();
      this._metadata.VocalCharacterHint = stream.ReadString();
      this._metadata.VocalGender = stream.ReadInt32AsLittleEndian();
    }

    this._metadata.CoveredBy = stream.ReadString();
    this._metadata.LoadingPhrase = stream.ReadString();
    this._metadata.YearSecondary = stream.ReadString();
    if (v2610 && stream.ReadBoolean()) {
      this._metadata.ReleaseDate = AbridgedFileInfo.DateTimeFromBinary(
        stream.ReadInt64AsLittleEndian(),
      );
    }

    this._metadata.LinkBandcamp = stream.ReadString();
    this._metadata.LinkBluesky = stream.ReadString();
    this._metadata.LinkFacebook = stream.ReadString();
    this._metadata.LinkInstagram = stream.ReadString();
    this._metadata.LinkNewgrounds = stream.ReadString();
    this._metadata.LinkSoundcloud = stream.ReadString();
    this._metadata.LinkSpotify = stream.ReadString();
    this._metadata.LinkTiktok = stream.ReadString();
    this._metadata.LinkTwitter = stream.ReadString();
    this._metadata.LinkOther = stream.ReadString();
    this._metadata.LinkYoutube = stream.ReadString();

    this._metadata.Location = stream.ReadString();

    this._metadata.CreditAlbumArtDesignedBy = stream.ReadString();
    this._metadata.CreditArrangedBy = stream.ReadString();
    if (v2610) this._metadata.CreditBackground = stream.ReadString();
    this._metadata.CreditComposedBy = stream.ReadString();
    this._metadata.CreditCourtesyOf = stream.ReadString();
    this._metadata.CreditEngineeredBy = stream.ReadString();
    this._metadata.CreditLicense = stream.ReadString();
    this._metadata.CreditMasteredBy = stream.ReadString();
    this._metadata.CreditMixedBy = stream.ReadString();
    this._metadata.CreditOther = stream.ReadString();
    this._metadata.CreditPerformedBy = stream.ReadString();
    this._metadata.CreditProducedBy = stream.ReadString();
    this._metadata.CreditPublishedBy = stream.ReadString();
    this._metadata.CreditWrittenBy = stream.ReadString();

    this._metadata.CharterAudio = stream.ReadString();
    this._metadata.CharterBass = stream.ReadString();
    if (v2610) this._metadata.CharterBass6F = stream.ReadString();
    this._metadata.CharterDrums = stream.ReadString();
    this._metadata.CharterEliteDrums = stream.ReadString();
    this._metadata.CharterGuitar = stream.ReadString();
    if (v2610) this._metadata.CharterGuitar6F = stream.ReadString();
    this._metadata.CharterKeys = stream.ReadString();
    this._metadata.CharterLowerDiff = stream.ReadString();
    this._metadata.CharterProBass = stream.ReadString();
    this._metadata.CharterProKeys = stream.ReadString();
    this._metadata.CharterProGuitar = stream.ReadString();
    if (v2610) {
      this._metadata.CharterRhythm = stream.ReadString();
      this._metadata.CharterRhythm6F = stream.ReadString();
    }
    this._metadata.CharterVenue = stream.ReadString();
    this._metadata.CharterVocals = stream.ReadString();

    this._settings.HopoThreshold = stream.ReadInt64AsLittleEndian();
    this._settings.SustainCutoffThreshold = stream.ReadInt64AsLittleEndian();
    this._settings.OverdriveMidiNote = stream.ReadInt32AsLittleEndian();

    // No hash recalc or setting sort strings needed for just reading.
  }

  public toString(): string {
    return `${this._metadata.Artist} - ${this._metadata.Name}`;
  }
}
