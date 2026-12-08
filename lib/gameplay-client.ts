"use client";

/**
 * Browser side of gameplay uploads: compress a phone video (WebCodecs through mediabunny, with the
 * device's hardware encoder when it has one), grab a thumbnail, shrink photos, and send everything
 * in parts to /api/gameplay. Compression runs here, not on the Pi: the upload gets ~10x smaller
 * and the server's CPU stays free. When the browser can't compress, the original goes up as is.
 */

import {
  ALL_FORMATS,
  BlobSource,
  BufferSource,
  BufferTarget,
  CanvasSink,
  Conversion,
  ConversionCanceledError,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  canEncodeVideo,
  type InputVideoTrack,
} from "mediabunny";
import {
  MAX_PHOTO_BYTES,
  MAX_VIDEO_BYTES,
  PHOTO_MAX_LONG_SIDE,
  THUMB_WIDTH,
  VIDEO_BITRATE,
  VIDEO_MAX_FPS,
  checkConvertedVideo,
  planVideoConversion,
  targetVideoSize,
  type VideoFallbackReason,
} from "@/lib/gameplay";

export class UploadError extends Error {
  constructor(
    message: string,
    /** Translation key under `gameplay.errors` for the message shown to the user. */
    readonly code: "tooLarge" | "unsupported" | "network" | "server" | "canceled",
  ) {
    super(message);
  }
}

export interface PreparedVideo {
  blob: Blob;
  compressed: boolean;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  thumbnail: Blob | null;
  /** Set when the original goes up because the compressed copy couldn't be made or used. */
  fallback?: VideoFallbackReason;
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new UploadError("Canceled", "canceled");
}

async function canvasToBlob(canvas: HTMLCanvasElement | OffscreenCanvas, type: string, quality: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), type, quality),
  );
}

async function videoThumbnail(track: InputVideoTrack, durationSec: number): Promise<Blob | null> {
  const sink = new CanvasSink(track, { width: Math.min(THUMB_WIDTH, track.displayWidth) });
  // A second in, or the middle of a very short clip: the first frame is often black.
  const frame = await sink.getCanvas(Math.min(1, durationSec / 2));
  return frame ? canvasToBlob(frame.canvas, "image/jpeg", 0.8) : null;
}

/** Duration of the video track of a finished conversion, or null when it has none (or can't be read). */
async function outputVideoDuration(buffer: ArrayBuffer): Promise<number | null> {
  const output = new Input({ source: new BufferSource(buffer), formats: ALL_FORMATS });
  try {
    const track = await output.getPrimaryVideoTrack();
    return track ? await track.computeDuration() : null;
  } catch {
    return null;
  } finally {
    output.dispose();
  }
}

/**
 * Compresses `file` to an MP4 (H.264, long side 1280, ~2.5 Mbps, audio copied). Falls back to the
 * original, with `fallback` saying why, when the browser can't decode/encode it, when the result
 * would lose the video or audio, or when it isn't smaller. Never returns a file without picture:
 * a phone's HEVC video in a browser without an HEVC decoder goes up as the original.
 * `onProgress` gets 0..1.
 */
export async function prepareVideo(
  file: File,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
): Promise<PreparedVideo> {
  const original = (fallback: VideoFallbackReason, meta: Partial<PreparedVideo> = {}): PreparedVideo => {
    if (file.size > MAX_VIDEO_BYTES) throw new UploadError("Video too large", "tooLarge");
    if (fallback !== "notSmaller") console.warn(`Video not compressed (${fallback}), uploading the original`);
    return { blob: file, compressed: false, width: null, height: null, durationMs: null, thumbnail: null, ...meta, fallback };
  };

  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") return original("noWebCodecs");

  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack().catch(() => null);
    if (!track) return original("noVideoTrack");
    const durationSec = await input.computeDuration();
    const decodable = await track.canDecode().catch(() => false);
    const meta = {
      width: track.displayWidth,
      height: track.displayHeight,
      durationMs: Math.round(durationSec * 1000),
      thumbnail: decodable ? await videoThumbnail(track, durationSec).catch(() => null) : null,
    };
    if (!decodable) return original("undecodable", meta);
    throwIfAborted(signal);
    if (!(await canEncodeVideo("avc").catch(() => false))) return original("noEncoder", meta);

    const size = targetVideoSize(track.displayWidth, track.displayHeight);
    const fps = (await track.computePacketStats(120).catch(() => null))?.averagePacketRate ?? 0;
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        ...size,
        fit: "contain",
        codec: "avc",
        quality: new Quality({ bitrate: VIDEO_BITRATE }),
        frameRate: fps > VIDEO_MAX_FPS + 1 ? VIDEO_MAX_FPS : undefined,
        forceTranscode: true,
      },
      // No audio options: AAC from phones is copied as is (Firefox can't encode AAC).
      showWarnings: false,
    });
    const plan = planVideoConversion({
      isValid: conversion.isValid,
      discarded: conversion.discardedTracks.map((d) => ({ type: d.track.type, reason: d.reason })),
    });
    if (!plan.ok) return original(plan.reason, meta);

    const onAbort = () => void conversion.cancel();
    signal?.addEventListener("abort", onAbort);
    conversion.onProgress = (p) => onProgress(Math.min(1, p));
    try {
      await conversion.execute();
    } catch (err) {
      if (err instanceof ConversionCanceledError || signal?.aborted) throw new UploadError("Canceled", "canceled");
      console.warn("Video compression failed", err);
      return original("failed", meta);
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }

    const buffer = output.target.buffer;
    const check = checkConvertedVideo({
      outputBytes: buffer?.byteLength ?? 0,
      originalBytes: file.size,
      videoDurationSec: buffer ? await outputVideoDuration(buffer) : null,
      sourceDurationSec: durationSec,
    });
    if (!check.ok || !buffer) return original(check.ok ? "badOutput" : check.reason, meta);
    return { ...meta, blob: new Blob([buffer], { type: "video/mp4" }), compressed: true, ...size };
  } finally {
    input.dispose();
  }
}

/** Shrinks a photo to PHOTO_MAX_LONG_SIDE as JPEG (the server re-encodes it to WebP). */
export async function preparePhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new UploadError("Unsupported image", "unsupported");
  }
  try {
    const scale = Math.min(1, PHOTO_MAX_LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.8, 0.65]) {
      const blob = await canvasToBlob(canvas, "image/jpeg", quality);
      if (blob.size <= MAX_PHOTO_BYTES) return blob;
    }
    throw new UploadError("Photo too large", "tooLarge");
  } finally {
    bitmap.close();
  }
}

async function errorMessage(res: Response): Promise<string> {
  const data = await res.json().catch(() => null);
  return (data && typeof data.error === "string" && data.error) || `HTTP ${res.status}`;
}

async function send(url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal });
  } catch (err) {
    if (signal?.aborted) throw new UploadError("Canceled", "canceled");
    throw new UploadError(String(err), "network");
  }
  if (!res.ok) {
    const message = await errorMessage(res);
    throw new UploadError(message, res.status === 413 ? "tooLarge" : res.status === 415 ? "unsupported" : "server");
  }
  return res;
}

const PARALLEL_PARTS = 3;
const PART_ATTEMPTS = 4;

/** Uploads a prepared video in parts; `onProgress` gets 0..1 of the bytes. Returns the media id. */
export async function uploadVideo(
  eventId: string,
  video: PreparedVideo,
  caption: string | null,
  onProgress: (p: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  const start = await send(
    `/api/gameplay/events/${encodeURIComponent(eventId)}/videos`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        size: video.blob.size,
        width: video.width,
        height: video.height,
        durationMs: video.durationMs,
        compressed: video.compressed,
        caption,
      }),
    },
    signal,
  );
  const { mediaId, partSize, parts } = (await start.json()) as { mediaId: string; partSize: number; parts: number };
  const base = `/api/gameplay/media/${encodeURIComponent(mediaId)}`;

  try {
    let sent = 0;
    let next = 1;
    const worker = async () => {
      while (next <= parts) {
        const n = next++;
        const chunk = video.blob.slice((n - 1) * partSize, Math.min(n * partSize, video.blob.size));
        for (let attempt = 1; ; attempt++) {
          throwIfAborted(signal);
          try {
            await send(`${base}/parts/${n}`, { method: "PUT", body: chunk }, signal);
            break;
          } catch (err) {
            const retryable = err instanceof UploadError && (err.code === "network" || err.code === "server");
            if (!retryable || attempt >= PART_ATTEMPTS) throw err;
            await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
          }
        }
        sent += chunk.size;
        onProgress(sent / video.blob.size);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL_PARTS, parts) }, worker));
    await send(`${base}/complete`, { method: "POST" }, signal);
  } catch (err) {
    // Frees the parts already stored; a lost request is caught by the server's stale cleanup.
    void fetch(base, { method: "DELETE" }).catch(() => {});
    throw err;
  }

  if (video.thumbnail) {
    await send(`${base}/thumbnail`, { method: "PUT", body: video.thumbnail }).catch((err) =>
      console.warn("Thumbnail upload failed", err),
    );
  }
  return mediaId;
}

export async function uploadPhoto(eventId: string, photo: Blob, caption: string | null, signal?: AbortSignal) {
  const query = caption ? `?caption=${encodeURIComponent(caption)}` : "";
  const res = await send(
    `/api/gameplay/events/${encodeURIComponent(eventId)}/photos${query}`,
    { method: "POST", body: photo },
    signal,
  );
  return ((await res.json()) as { mediaId: string }).mediaId;
}

export function mediaFileUrl(mediaId: string, thumb = false): string {
  return `/api/gameplay/media/${encodeURIComponent(mediaId)}/file${thumb ? "?thumb=1" : ""}`;
}
