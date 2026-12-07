import { z } from "zod";
import { MAX_SONGS_PER_MEDIA, MAX_VIDEO_BYTES, SHARE_KEY_MAX, SHARE_KEY_MIN } from "@/lib/gameplay";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

export const eventBody = z
  .object({
    title: z.string({ error: "Title is required" }).trim().min(1, "Title is required").max(200, "Title is too long"),
    description: optionalText(4000),
    startsAt: z.coerce.date({ error: "Start date is required" }),
    endsAt: z.coerce.date().nullish().transform((v) => v ?? null),
    locationName: optionalText(200),
    latitude: z.number().min(-90).max(90).nullish().transform((v) => v ?? null),
    longitude: z.number().min(-180).max(180).nullish().transform((v) => v ?? null),
  })
  .refine((e) => !e.endsAt || e.endsAt >= e.startsAt, { error: "The end must be after the start", path: ["endsAt"] })
  .refine((e) => (e.latitude === null) === (e.longitude === null), { error: "Map pin needs latitude and longitude" });

export const videoUploadBody = z.object({
  size: z.number().int().min(1).max(MAX_VIDEO_BYTES, "Video is too large"),
  width: z.number().int().min(1).max(10000).nullish().transform((v) => v ?? null),
  height: z.number().int().min(1).max(10000).nullish().transform((v) => v ?? null),
  durationMs: z.number().int().min(0).max(24 * 3600 * 1000).nullish().transform((v) => v ?? null),
  compressed: z.boolean(),
  caption: optionalText(500),
});

export const mediaPatchBody = z.object({
  caption: optionalText(500).optional(),
  songs: z
    .array(
      z.object({
        songId: z.string().min(1).max(64),
        startSeconds: z.number().int().min(0).max(24 * 3600).nullish().transform((v) => v ?? null),
      }),
    )
    .max(MAX_SONGS_PER_MEDIA, "Too many songs")
    .optional(),
});

export const shareBody = z.object({
  key: z
    .string({ error: "Key is required" })
    .trim()
    .min(SHARE_KEY_MIN, `The key needs at least ${SHARE_KEY_MIN} characters`)
    .max(SHARE_KEY_MAX, "The key is too long"),
  newLink: z.boolean().optional().default(false),
});

export const unlockBody = z.object({ key: z.string().max(SHARE_KEY_MAX * 2).default("") });
