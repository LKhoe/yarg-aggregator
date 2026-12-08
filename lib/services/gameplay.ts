import { randomUUID } from "node:crypto";
import sharp, { type OutputInfo } from "sharp";
import { and, asc, count, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  artist,
  gameplayEvent,
  gameplayEventPlay,
  gameplayMedia,
  gameplayMediaSong,
  song,
  type GameplayEvent,
} from "@/lib/db/schema";
import { songKey } from "@/services/songs/normalize";
import type { YargPlay } from "@/lib/yarg-history";
import { ApiError } from "@/lib/api/route";
import {
  MAX_VIDEO_BYTES,
  PART_SIZE,
  PHOTO_MAX_LONG_SIDE,
  THUMB_WIDTH,
  partCount,
  partLength,
  sniffImage,
  sniffVideo,
  type VideoMimeType,
} from "@/lib/gameplay";
import {
  abortMultipartUpload,
  completeMultipartUpload,
  createMultipartUpload,
  deleteObjects,
  isStorageConfigured,
  putObject,
  uploadPart,
} from "@/lib/services/storage";
import { hashShareKey, newShareToken } from "@/lib/services/gameplay-share";

/** Uploads left unfinished this long are dropped (their S3 parts freed) by the next upload. */
const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;

export interface EventInput {
  description: string | null;
  startsAt: Date;
  endsAt: Date | null;
  locationName: string;
  latitude: number | null;
  longitude: number | null;
}

export interface MediaSongView {
  songId: string;
  title: string;
  artist: string | null;
  albumImageUrl: string | null;
  startSeconds: number | null;
}

export interface MediaView {
  id: string;
  kind: "video" | "photo";
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  compressed: boolean;
  caption: string | null;
  hasThumb: boolean;
  createdAt: string;
  songs: MediaSongView[];
}

/** No title: shown as formatEventTitle(locale, locationName, startsAt) (components/gameplay/format.ts). */
export interface EventView {
  id: string;
  description: string | null;
  startsAt: string;
  endsAt: string | null;
  locationName: string;
  latitude: number | null;
  longitude: number | null;
}

export interface PlayView {
  id: string;
  playedAt: string;
  title: string;
  artist: string;
  charter: string | null;
  songId: string | null;
  albumImageUrl: string | null;
  bandScore: number;
  bandStars: number;
  songSpeed: number;
  hasBots: boolean;
  players: YargPlay["players"];
}

export interface AdminEventView extends EventView {
  shareToken: string | null;
}

function requireStorage() {
  if (!isStorageConfigured()) throw new ApiError(503, "File storage is not configured");
}

function eventView(e: GameplayEvent): EventView {
  return {
    id: e.id,
    description: e.description,
    startsAt: e.startsAt.toISOString(),
    endsAt: e.endsAt?.toISOString() ?? null,
    locationName: e.locationName,
    latitude: e.latitude,
    longitude: e.longitude,
  };
}

export function adminEventView(e: GameplayEvent): AdminEventView {
  return { ...eventView(e), shareToken: e.shareToken };
}

export { eventView as publicEventView };

function objectKeyFor(eventId: string, mediaId: string, ext: string) {
  return `gameplay/${eventId}/${mediaId}.${ext}`;
}

function thumbKeyFor(eventId: string, mediaId: string) {
  return `gameplay/${eventId}/${mediaId}-thumb.webp`;
}

// ---------------------------------------------------------------------------------------------
// Events

export async function listEvents() {
  const rows = await db
    .select({
      event: gameplayEvent,
      mediaCount: count(gameplayMedia.id),
      // Cover: the first ready item that has a thumbnail
      coverId: sql<string | null>`(
        SELECT m.id FROM gameplay_media m
         WHERE m.event_id = ${gameplayEvent.id} AND m.status = 'ready' AND m.thumb_key IS NOT NULL
         ORDER BY m.created_at ASC LIMIT 1)`,
    })
    .from(gameplayEvent)
    .leftJoin(gameplayMedia, and(eq(gameplayMedia.eventId, gameplayEvent.id), eq(gameplayMedia.status, "ready")))
    .groupBy(gameplayEvent.id)
    .orderBy(desc(gameplayEvent.startsAt));
  return rows.map((r) => ({ ...adminEventView(r.event), mediaCount: Number(r.mediaCount), coverId: r.coverId }));
}

export async function getEvent(id: string): Promise<GameplayEvent | null> {
  const [row] = await db.select().from(gameplayEvent).where(eq(gameplayEvent.id, id)).limit(1);
  return row ?? null;
}

export async function getEventByShareToken(token: string): Promise<GameplayEvent | null> {
  const [row] = await db.select().from(gameplayEvent).where(eq(gameplayEvent.shareToken, token)).limit(1);
  return row ?? null;
}

export async function createEvent(input: EventInput, userId: string) {
  const [row] = await db.insert(gameplayEvent).values({ ...input, createdBy: userId }).returning();
  return adminEventView(row);
}

export async function updateEvent(id: string, input: EventInput) {
  const [row] = await db
    .update(gameplayEvent)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(gameplayEvent.id, id))
    .returning();
  if (!row) throw new ApiError(404, "Event not found");
  return adminEventView(row);
}

export async function deleteEvent(id: string) {
  const media = await db.select().from(gameplayMedia).where(eq(gameplayMedia.eventId, id));
  await removeMediaObjects(media);
  const deleted = await db.delete(gameplayEvent).where(eq(gameplayEvent.id, id)).returning({ id: gameplayEvent.id });
  if (deleted.length === 0) throw new ApiError(404, "Event not found");
}

/** Sets (or changes) the key; keeps the link unless `newLink`, which also signs everyone out. */
export async function setShare(id: string, key: string, newLink: boolean) {
  const event = await getEvent(id);
  if (!event) throw new ApiError(404, "Event not found");
  // Access cookies are signed with the token and the key's hash (shareBinding), so a new key or a
  // new link signs everyone out.
  const token = !event.shareToken || newLink ? newShareToken() : event.shareToken;
  await db
    .update(gameplayEvent)
    .set({ shareToken: token, shareKeyHash: await hashShareKey(key), updatedAt: new Date() })
    .where(eq(gameplayEvent.id, id));
  return { shareToken: token };
}

export async function disableShare(id: string) {
  await db
    .update(gameplayEvent)
    .set({ shareToken: null, shareKeyHash: null, updatedAt: new Date() })
    .where(eq(gameplayEvent.id, id));
}

// ---------------------------------------------------------------------------------------------
// Media

export async function listMedia(eventId: string): Promise<MediaView[]> {
  const media = await db
    .select()
    .from(gameplayMedia)
    .where(and(eq(gameplayMedia.eventId, eventId), eq(gameplayMedia.status, "ready")))
    .orderBy(asc(gameplayMedia.createdAt));
  if (media.length === 0) return [];

  const songs = await db
    .select({
      mediaId: gameplayMediaSong.mediaId,
      songId: song.id,
      title: song.title,
      artist: artist.name,
      albumImageUrl: song.albumImageUrl,
      startSeconds: gameplayMediaSong.startSeconds,
    })
    .from(gameplayMediaSong)
    .innerJoin(song, eq(song.id, gameplayMediaSong.songId))
    .leftJoin(artist, eq(artist.id, song.artistId))
    .where(inArray(gameplayMediaSong.mediaId, media.map((m) => m.id)))
    .orderBy(sql`${gameplayMediaSong.startSeconds} ASC NULLS LAST`, asc(gameplayMediaSong.id));

  return media.map((m) => ({
    id: m.id,
    kind: m.kind,
    mimeType: m.mimeType,
    sizeBytes: m.sizeBytes,
    width: m.width,
    height: m.height,
    durationMs: m.durationMs,
    compressed: m.compressed,
    caption: m.caption,
    hasThumb: Boolean(m.thumbKey),
    createdAt: m.createdAt.toISOString(),
    songs: songs
      .filter((s) => s.mediaId === m.id)
      .map(({ songId, title, artist: a, albumImageUrl, startSeconds }) => ({
        songId,
        title,
        artist: a,
        albumImageUrl,
        startSeconds,
      })),
  }));
}

export async function getMedia(id: string) {
  const [row] = await db.select().from(gameplayMedia).where(eq(gameplayMedia.id, id)).limit(1);
  return row ?? null;
}

async function requireMedia(id: string) {
  const media = await getMedia(id);
  if (!media) throw new ApiError(404, "Media not found");
  return media;
}

async function removeMediaObjects(media: { objectKey: string; thumbKey: string | null; uploadId: string | null }[]) {
  if (media.length === 0) return;
  requireStorage();
  for (const m of media) if (m.uploadId) await abortMultipartUpload(m.objectKey, m.uploadId);
  await deleteObjects(media.flatMap((m) => [m.objectKey, ...(m.thumbKey ? [m.thumbKey] : [])]));
}

/** Drops uploads nobody finished (closed tab, lost connection) and frees their parts. */
export async function cleanStaleUploads(now = Date.now()) {
  const stale = await db
    .select()
    .from(gameplayMedia)
    .where(and(eq(gameplayMedia.status, "uploading"), lt(gameplayMedia.createdAt, new Date(now - STALE_UPLOAD_MS))));
  if (stale.length === 0) return 0;
  await removeMediaObjects(stale);
  await db.delete(gameplayMedia).where(inArray(gameplayMedia.id, stale.map((m) => m.id)));
  return stale.length;
}

export interface VideoUploadInput {
  size: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  compressed: boolean;
  caption: string | null;
}

export async function startVideoUpload(eventId: string, userId: string, input: VideoUploadInput) {
  requireStorage();
  if (!(await getEvent(eventId))) throw new ApiError(404, "Event not found");
  if (input.size > MAX_VIDEO_BYTES) throw new ApiError(413, "Video is too large");
  await cleanStaleUploads().catch((err) => console.error("gameplay: stale upload cleanup failed", err));

  const id = randomUUID();
  // The real type is checked on part 1; until then assume MP4 (what the browser produces).
  const objectKey = objectKeyFor(eventId, id, "mp4");
  const uploadId = await createMultipartUpload(objectKey, "video/mp4");
  await db.insert(gameplayMedia).values({
    id,
    eventId,
    kind: "video",
    status: "uploading",
    objectKey,
    mimeType: "video/mp4",
    sizeBytes: input.size,
    width: input.width,
    height: input.height,
    durationMs: input.durationMs,
    compressed: input.compressed,
    caption: input.caption,
    uploadId,
    uploadedBy: userId,
  });
  return { mediaId: id, partSize: PART_SIZE, parts: partCount(input.size) };
}

export async function receivePart(mediaId: string, n: number, body: Buffer) {
  requireStorage();
  const media = await requireMedia(mediaId);
  if (media.status !== "uploading" || !media.uploadId) throw new ApiError(409, "Upload is not in progress");
  const expected = partLength(media.sizeBytes, n);
  if (expected < 0) throw new ApiError(400, "Invalid part number");
  if (body.length !== expected) throw new ApiError(400, `Part ${n} must be ${expected} bytes`);

  if (n === 1) {
    const type: VideoMimeType | null = sniffVideo(body.subarray(0, 16));
    if (!type) throw new ApiError(415, "Not a supported video file (MP4, MOV or WebM)");
    if (type !== media.mimeType) {
      await db.update(gameplayMedia).set({ mimeType: type }).where(eq(gameplayMedia.id, mediaId));
    }
  }

  const etag = await uploadPart(media.objectKey, media.uploadId, n, body);
  // Atomic append: parts may arrive in parallel. A retried part appears twice; the last one wins.
  await db
    .update(gameplayMedia)
    .set({ uploadParts: sql`${gameplayMedia.uploadParts} || ${JSON.stringify([{ n, etag }])}::jsonb` })
    .where(eq(gameplayMedia.id, mediaId));
}

export async function completeVideoUpload(mediaId: string) {
  requireStorage();
  const media = await requireMedia(mediaId);
  if (media.status === "ready") return;
  if (!media.uploadId) throw new ApiError(409, "Upload is not in progress");

  const byPart = new Map<number, string>();
  for (const p of media.uploadParts) byPart.set(p.n, p.etag);
  const total = partCount(media.sizeBytes);
  const parts = [];
  for (let n = 1; n <= total; n++) {
    const etag = byPart.get(n);
    if (!etag) throw new ApiError(409, `Part ${n} is missing`);
    parts.push({ n, etag });
  }
  await completeMultipartUpload(media.objectKey, media.uploadId, parts);
  await db
    .update(gameplayMedia)
    .set({ status: "ready", uploadId: null, uploadParts: [] })
    .where(eq(gameplayMedia.id, mediaId));
}

/** Thumbnail made by the browser (a frame of the video); re-encoded here so only a clean image is stored. */
export async function setThumbnail(mediaId: string, body: Buffer) {
  requireStorage();
  const media = await requireMedia(mediaId);
  if (!sniffImage(body.subarray(0, 16))) throw new ApiError(415, "Thumbnail must be a JPEG, PNG or WebP image");
  const thumb = await sharp(body, { limitInputPixels: 50_000_000 })
    .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: 75 })
    .toBuffer()
    .catch(() => {
      throw new ApiError(415, "Invalid image");
    });
  const key = thumbKeyFor(media.eventId, media.id);
  await putObject(key, thumb, "image/webp");
  await db.update(gameplayMedia).set({ thumbKey: key }).where(eq(gameplayMedia.id, mediaId));
}

/** Photos: re-encoded to WebP (also drops EXIF, so no GPS position leaks through a shared link). */
export async function uploadPhoto(eventId: string, userId: string, body: Buffer, caption: string | null) {
  requireStorage();
  if (!(await getEvent(eventId))) throw new ApiError(404, "Event not found");
  if (!sniffImage(body.subarray(0, 16))) throw new ApiError(415, "Photo must be a JPEG, PNG or WebP image");

  let image: Buffer;
  let thumb: Buffer;
  let info: OutputInfo;
  try {
    const base = sharp(body, { limitInputPixels: 100_000_000 }).rotate();
    ({ data: image, info } = await base
      .clone()
      .resize({ width: PHOTO_MAX_LONG_SIDE, height: PHOTO_MAX_LONG_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true }));
    thumb = await base.clone().resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  } catch {
    throw new ApiError(415, "Invalid image");
  }

  const id = randomUUID();
  const objectKey = objectKeyFor(eventId, id, "webp");
  const thumbKey = thumbKeyFor(eventId, id);
  await putObject(objectKey, image, "image/webp");
  await putObject(thumbKey, thumb, "image/webp");
  await db.insert(gameplayMedia).values({
    id,
    eventId,
    kind: "photo",
    status: "ready",
    objectKey,
    thumbKey,
    mimeType: "image/webp",
    sizeBytes: image.length,
    width: info.width,
    height: info.height,
    caption,
    uploadedBy: userId,
  });
  return { mediaId: id };
}

export async function updateMedia(
  mediaId: string,
  input: { caption?: string | null; songs?: { songId: string; startSeconds: number | null }[] },
) {
  await requireMedia(mediaId);
  await db.transaction(async (tx) => {
    if (input.caption !== undefined) {
      await tx.update(gameplayMedia).set({ caption: input.caption }).where(eq(gameplayMedia.id, mediaId));
    }
    if (input.songs) {
      const ids = [...new Set(input.songs.map((s) => s.songId))];
      if (ids.length > 0) {
        const found = await tx.select({ id: song.id }).from(song).where(inArray(song.id, ids));
        if (found.length !== ids.length) throw new ApiError(400, "Unknown song");
      }
      await tx.delete(gameplayMediaSong).where(eq(gameplayMediaSong.mediaId, mediaId));
      if (input.songs.length > 0) {
        await tx.insert(gameplayMediaSong).values(input.songs.map((s) => ({ mediaId, ...s })));
      }
    }
  });
}

export async function deleteMedia(mediaId: string) {
  const media = await requireMedia(mediaId);
  await removeMediaObjects([media]);
  await db.delete(gameplayMedia).where(eq(gameplayMedia.id, mediaId));
}

// ---------------------------------------------------------------------------------------------
// Plays (YARG history)

export async function listPlays(eventId: string): Promise<PlayView[]> {
  const rows = await db
    .select({ play: gameplayEventPlay, albumImageUrl: song.albumImageUrl })
    .from(gameplayEventPlay)
    .leftJoin(song, eq(song.id, gameplayEventPlay.songId))
    .where(eq(gameplayEventPlay.eventId, eventId))
    .orderBy(asc(gameplayEventPlay.playedAt), asc(gameplayEventPlay.id));
  return rows.map(({ play: p, albumImageUrl }) => ({
    id: p.id,
    playedAt: p.playedAt.toISOString(),
    title: p.title,
    artist: p.artist,
    charter: p.charter,
    songId: p.songId,
    albumImageUrl,
    bandScore: p.bandScore,
    bandStars: p.bandStars,
    songSpeed: p.songSpeed,
    hasBots: p.hasBots,
    players: p.players,
  }));
}

/** Saves plays read from YARG's history; ones already saved (same sourceKey) are skipped. */
export async function importPlays(eventId: string, plays: (Omit<YargPlay, "playedAt"> & { playedAt: Date })[]) {
  if (!(await getEvent(eventId))) throw new ApiError(404, "Event not found");
  // Link to the catalog by song identity (same key the fetch pipeline uses)
  const keys = [...new Set(plays.map((p) => songKey(p.title, p.artist)))];
  const found = await db.select({ id: song.id, key: song.key }).from(song).where(inArray(song.key, keys));
  const idByKey = new Map(found.map((s) => [s.key, s.id]));

  const inserted = await db
    .insert(gameplayEventPlay)
    .values(
      plays.map((p) => ({
        eventId,
        sourceKey: p.sourceKey,
        playedAt: p.playedAt,
        title: p.title,
        artist: p.artist,
        charter: p.charter,
        songId: idByKey.get(songKey(p.title, p.artist)) ?? null,
        bandScore: p.bandScore,
        bandStars: p.bandStars,
        songSpeed: p.songSpeed,
        hasBots: p.hasBots,
        players: p.players,
      })),
    )
    .onConflictDoNothing({ target: [gameplayEventPlay.eventId, gameplayEventPlay.sourceKey] })
    .returning({ id: gameplayEventPlay.id });
  return { added: inserted.length, skipped: plays.length - inserted.length };
}

export async function deletePlay(eventId: string, playId: string) {
  const deleted = await db
    .delete(gameplayEventPlay)
    .where(and(eq(gameplayEventPlay.id, playId), eq(gameplayEventPlay.eventId, eventId)))
    .returning({ id: gameplayEventPlay.id });
  if (deleted.length === 0) throw new ApiError(404, "Play not found");
}
