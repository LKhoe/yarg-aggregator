import { describe, it, expect } from "vitest";
import {
  PART_SIZE,
  checkConvertedVideo,
  formatDuration,
  parseDuration,
  parseRangeHeader,
  partCount,
  partLength,
  planVideoConversion,
  sniffImage,
  sniffVideo,
  targetVideoSize,
} from "./gameplay";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("parts", () => {
  it("splits a size into PART_SIZE parts, the last one smaller", () => {
    const size = PART_SIZE * 2 + 10;
    expect(partCount(size)).toBe(3);
    expect(partLength(size, 1)).toBe(PART_SIZE);
    expect(partLength(size, 3)).toBe(10);
  });

  it("an exact multiple has no empty last part", () => {
    expect(partCount(PART_SIZE * 2)).toBe(2);
    expect(partLength(PART_SIZE * 2, 2)).toBe(PART_SIZE);
  });

  it("rejects part numbers out of range", () => {
    expect(partLength(100, 0)).toBe(-1);
    expect(partLength(100, 2)).toBe(-1);
    expect(partLength(100, 1.5)).toBe(-1);
  });
});

describe("targetVideoSize", () => {
  it("fits the long side in 1280, keeping the aspect ratio", () => {
    expect(targetVideoSize(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(targetVideoSize(1080, 1920)).toEqual({ width: 720, height: 1280 });
    expect(targetVideoSize(3840, 2160)).toEqual({ width: 1280, height: 720 });
  });

  it("never upscales and keeps even sizes", () => {
    expect(targetVideoSize(640, 360)).toEqual({ width: 640, height: 360 });
    expect(targetVideoSize(1281, 721)).toEqual({ width: 1280, height: 720 });
    const { width, height } = targetVideoSize(1440, 1080);
    expect(width % 2).toBe(0);
    expect(height % 2).toBe(0);
  });
});

describe("sniffing", () => {
  it("knows MP4, QuickTime and WebM", () => {
    expect(sniffVideo(bytes([0, 0, 0, 0x20], "ftypisom", [0, 0]))).toBe("video/mp4");
    expect(sniffVideo(bytes([0, 0, 0, 0x14], "ftypqt  ", [0, 0]))).toBe("video/quicktime");
    expect(sniffVideo(bytes([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))).toBe("video/webm");
  });

  it("rejects anything else", () => {
    expect(sniffVideo(bytes("<html><body>hi"))).toBeNull();
    expect(sniffVideo(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
  });

  it("knows JPEG, PNG and WebP images", () => {
    expect(sniffImage(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImage(bytes("RIFF", [1, 2, 3, 4], "WEBP"))).toBe("image/webp");
    expect(sniffImage(bytes("<svg xmlns=")) ).toBeNull();
  });
});

describe("parseRangeHeader", () => {
  it("passes single ranges through", () => {
    expect(parseRangeHeader("bytes=0-")).toBe("bytes=0-");
    expect(parseRangeHeader("bytes=100-199")).toBe("bytes=100-199");
    expect(parseRangeHeader("bytes=-500")).toBe("bytes=-500");
  });

  it("ignores missing, multi-range and malformed headers", () => {
    expect(parseRangeHeader(null)).toBeNull();
    expect(parseRangeHeader("bytes=0-1,5-9")).toBeNull();
    expect(parseRangeHeader("bytes=-")).toBeNull();
    expect(parseRangeHeader("bytes=9-1")).toBeNull();
    expect(parseRangeHeader("items=0-1")).toBeNull();
  });
});

describe("durations", () => {
  it("formats seconds as m:ss or h:mm:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65.9)).toBe("1:05");
    expect(formatDuration(3723)).toBe("1:02:03");
  });

  it("parses what it formats", () => {
    expect(parseDuration("1:05")).toBe(65);
    expect(parseDuration("65")).toBe(65);
    expect(parseDuration("1:02:03")).toBe(3723);
    expect(parseDuration(" 0:30 ")).toBe(30);
  });

  it("rejects text that isn't a time", () => {
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("1:5:")).toBeNull();
    expect(parseDuration("abc")).toBeNull();
    expect(parseDuration("-1")).toBeNull();
  });
});

describe("planVideoConversion", () => {
  it("uses a conversion that keeps every track", () => {
    expect(planVideoConversion({ isValid: true, discarded: [] })).toEqual({ ok: true });
  });

  it("refuses a valid conversion that would drop an undecodable video (iPhone HEVC → audio-only MP4)", () => {
    const plan = planVideoConversion({
      isValid: true,
      discarded: [{ type: "video", reason: "undecodable_source_codec" }],
    });
    expect(plan).toEqual({ ok: false, reason: "undecodable" });
  });

  it("names the missing encoder and other video losses", () => {
    expect(planVideoConversion({ isValid: true, discarded: [{ type: "video", reason: "no_encodable_target_codec" }] }))
      .toEqual({ ok: false, reason: "noEncoder" });
    expect(planVideoConversion({ isValid: true, discarded: [{ type: "video", reason: "cannot_copy" }] }))
      .toEqual({ ok: false, reason: "failed" });
  });

  it("refuses a conversion that drops the audio or is invalid", () => {
    expect(planVideoConversion({ isValid: true, discarded: [{ type: "audio", reason: "no_encodable_target_codec" }] }))
      .toEqual({ ok: false, reason: "audioLost" });
    expect(planVideoConversion({ isValid: false, discarded: [] })).toEqual({ ok: false, reason: "failed" });
  });
});

describe("checkConvertedVideo", () => {
  const base = { outputBytes: 70e6, originalBytes: 300e6, videoDurationSec: 254.7, sourceDurationSec: 254.8 };

  it("accepts a smaller output with a full-length video track", () => {
    expect(checkConvertedVideo(base)).toEqual({ ok: true });
  });

  it("rejects an output without a video track", () => {
    expect(checkConvertedVideo({ ...base, outputBytes: 5e6, videoDurationSec: null }))
      .toEqual({ ok: false, reason: "badOutput" });
  });

  it("rejects a video track that stops early", () => {
    expect(checkConvertedVideo({ ...base, videoDurationSec: 10 })).toEqual({ ok: false, reason: "badOutput" });
  });

  it("keeps the original when the output isn't smaller", () => {
    expect(checkConvertedVideo({ ...base, outputBytes: 300e6 })).toEqual({ ok: false, reason: "notSmaller" });
  });
});
