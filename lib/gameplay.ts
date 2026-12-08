/**
 * Gameplay events: limits and pure helpers shared by the browser (compression, upload) and the
 * server (validation). No Node or DOM imports here.
 */

/**
 * Videos go up in parts of this size (the last one is smaller). Kept under 10 MB: Next's proxy
 * buffers request bodies up to 10 MB, and Cloudflare's tunnel refuses bodies over 100 MB.
 * S3 needs parts of at least 5 MiB except the last.
 */
export const PART_SIZE = 8 * 1024 * 1024;
/** Largest video accepted (an uncompressed original from a phone). */
export const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
/** Photos are resized in the browser first, then re-encoded by the server. */
export const MAX_PHOTO_BYTES = PART_SIZE;
export const MAX_THUMB_BYTES = 1024 * 1024;

/** Compression target: the long side of the output video, its bitrate and frame rate. */
export const VIDEO_MAX_LONG_SIDE = 1280;
export const VIDEO_BITRATE = 2_500_000;
export const AUDIO_BITRATE = 128_000;
export const VIDEO_MAX_FPS = 30;
/** Photo size sent by the browser and stored by the server (long side). */
export const PHOTO_MAX_LONG_SIDE = 2048;
export const THUMB_WIDTH = 480;

export const VIDEO_MIME_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export type VideoMimeType = (typeof VIDEO_MIME_TYPES)[number];

export const MAX_SONGS_PER_MEDIA = 30;
/** Plays sent in one import of YARG history (an event rarely has more) */
export const MAX_PLAYS_PER_IMPORT = 500;
export const SHARE_KEY_MIN = 4;
export const SHARE_KEY_MAX = 64;

export function partCount(size: number): number {
  return Math.max(1, Math.ceil(size / PART_SIZE));
}

/** Expected byte length of part `n` (1-based) of a `size`-byte upload. */
export function partLength(size: number, n: number): number {
  const count = partCount(size);
  if (!Number.isInteger(n) || n < 1 || n > count) return -1;
  return n < count ? PART_SIZE : size - (count - 1) * PART_SIZE;
}

/** Output size for a video: fits the long side in `maxLongSide`, never upscales, even numbers (H.264). */
export function targetVideoSize(
  width: number,
  height: number,
  maxLongSide = VIDEO_MAX_LONG_SIDE,
): { width: number; height: number } {
  const scale = Math.min(1, maxLongSide / Math.max(width, height));
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/**
 * Why a video went up as the original instead of the browser's compressed copy.
 * `undecodable`: the browser can't decode the source (e.g. iPhone HEVC/HDR in Firefox or in Chrome
 * without the OS's HEVC decoder): the only case worth telling the user about.
 */
export type VideoFallbackReason =
  | "noWebCodecs"
  | "noVideoTrack"
  | "undecodable"
  | "noEncoder"
  | "audioLost"
  | "failed"
  | "badOutput"
  | "notSmaller";

/** What a conversion would drop, as mediabunny reports it in `Conversion.discardedTracks`. */
export interface DiscardedTrackInfo {
  type: string; // "video" | "audio" | "subtitle"
  reason: string; // e.g. "undecodable_source_codec", "no_encodable_target_codec"
}

/**
 * Decides, before running it, whether a conversion may be used. A conversion that drops the video
 * track is still "valid" for mediabunny (the audio remains), and running it saves an audio-only MP4:
 * that is how iPhone HEVC videos ended up without picture. Any lost video or audio means the original.
 */
export function planVideoConversion(c: {
  isValid: boolean;
  discarded: DiscardedTrackInfo[];
}): { ok: true } | { ok: false; reason: VideoFallbackReason } {
  const video = c.discarded.find((d) => d.type === "video");
  if (video) {
    return {
      ok: false,
      reason:
        video.reason === "undecodable_source_codec" || video.reason === "unknown_source_codec"
          ? "undecodable"
          : video.reason === "no_encodable_target_codec"
            ? "noEncoder"
            : "failed",
    };
  }
  if (c.discarded.some((d) => d.type === "audio")) return { ok: false, reason: "audioLost" };
  if (!c.isValid) return { ok: false, reason: "failed" };
  return { ok: true };
}

/**
 * Checks the compressed file itself before it replaces the original: it must have a video track
 * covering (almost) the whole source and be smaller than the original.
 */
export function checkConvertedVideo(c: {
  outputBytes: number;
  originalBytes: number;
  /** Duration of the output's video track in seconds, or null when the output has no video track. */
  videoDurationSec: number | null;
  sourceDurationSec: number;
}): { ok: true } | { ok: false; reason: VideoFallbackReason } {
  if (c.outputBytes <= 0 || c.videoDurationSec === null) return { ok: false, reason: "badOutput" };
  if (c.sourceDurationSec > 0 && c.videoDurationSec < c.sourceDurationSec * 0.9) {
    return { ok: false, reason: "badOutput" };
  }
  if (c.outputBytes >= c.originalBytes) return { ok: false, reason: "notSmaller" };
  return { ok: true };
}

/** Container type from the first bytes of a video file, or null when it is not one we accept. */
export function sniffVideo(head: Uint8Array): VideoMimeType | null {
  if (head.length >= 12 && ascii(head, 4, 8) === "ftyp") {
    return ascii(head, 8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
  }
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return "video/webm";
  }
  return null;
}

export type ImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export function sniffImage(head: Uint8Array): ImageMimeType | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 8 && ascii(head, 1, 4) === "PNG" && head[0] === 0x89) return "image/png";
  if (head.length >= 12 && ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WEBP") return "image/webp";
  return null;
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

/**
 * A single `bytes=` range, as browsers send for video seeking, or null (no or unsupported header:
 * serve the whole file). Multi-range requests are answered with the whole file.
 */
export function parseRangeHeader(header: string | null): string | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] !== "" && m[2] !== "" && Number(m[2]) < Number(m[1])) return null;
  return `bytes=${m[1]}-${m[2]}`;
}

/** "1:05", "12:00", "1:02:03" */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** Parses "1:05", "65", "1:02:03" into seconds; null when it isn't a time. */
export function parseDuration(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return null;
  return t.split(":").reduce((acc, part) => acc * 60 + Number(part), 0);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * An event's day ("2026-12-10", as stored in `gameplay_event.date` and sent by <input type="date">)
 * as local midnight, or null when it is not a real calendar day. Never `new Date("2026-12-10")`:
 * that is UTC midnight, the previous evening in Brazil.
 */
export function parseEventDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(y, mo - 1, d);
  return day.getFullYear() === y && day.getMonth() === mo - 1 && day.getDate() === d ? day : null;
}

/** Today in the browser's time zone, as "2026-12-10" (default day of a new event). */
export function todayEventDate(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
