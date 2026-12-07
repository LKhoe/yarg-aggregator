import { describe, it, expect } from "vitest";
import { eventBody, mediaPatchBody, shareBody, videoUploadBody } from "./gameplay-schemas";
import { MAX_VIDEO_BYTES } from "@/lib/gameplay";

describe("eventBody", () => {
  const base = { title: " Party ", startsAt: "2026-12-06T20:00:00.000Z" };

  it("accepts the form's body, with empty fields as null", () => {
    const r = eventBody.parse({ ...base, description: "", endsAt: null, locationName: "", latitude: null, longitude: null });
    expect(r).toMatchObject({ title: "Party", description: null, endsAt: null, locationName: null, latitude: null });
    expect(r.startsAt).toBeInstanceOf(Date);
  });

  it("needs a title and a start", () => {
    expect(eventBody.safeParse({ ...base, title: "  " }).success).toBe(false);
    expect(eventBody.safeParse({ title: "x" }).success).toBe(false);
  });

  it("rejects an end before the start", () => {
    expect(eventBody.safeParse({ ...base, endsAt: "2026-12-06T19:00:00.000Z" }).success).toBe(false);
  });

  it("needs both coordinates, within range", () => {
    expect(eventBody.safeParse({ ...base, latitude: -23.5, longitude: -46.6 }).success).toBe(true);
    expect(eventBody.safeParse({ ...base, latitude: -23.5 }).success).toBe(false);
    expect(eventBody.safeParse({ ...base, latitude: 91, longitude: 0 }).success).toBe(false);
  });
});

describe("videoUploadBody", () => {
  it("accepts what the uploader sends", () => {
    const body = { size: 1000, width: 1280, height: 720, durationMs: 5000, compressed: true, caption: null };
    expect(videoUploadBody.parse(body)).toMatchObject(body);
  });

  it("rejects an empty or a too large video", () => {
    expect(videoUploadBody.safeParse({ size: 0, compressed: true }).success).toBe(false);
    expect(videoUploadBody.safeParse({ size: MAX_VIDEO_BYTES + 1, compressed: false }).success).toBe(false);
  });
});

describe("mediaPatchBody", () => {
  it("accepts songs with and without a start time", () => {
    const r = mediaPatchBody.parse({ caption: "x", songs: [{ songId: "s1", startSeconds: 65 }, { songId: "s2", startSeconds: null }] });
    expect(r.songs).toEqual([{ songId: "s1", startSeconds: 65 }, { songId: "s2", startSeconds: null }]);
  });

  it("rejects negative times and too many songs", () => {
    expect(mediaPatchBody.safeParse({ songs: [{ songId: "s1", startSeconds: -1 }] }).success).toBe(false);
    expect(mediaPatchBody.safeParse({ songs: Array.from({ length: 31 }, () => ({ songId: "s" })) }).success).toBe(false);
  });
});

describe("shareBody", () => {
  it("needs a key of at least 4 characters", () => {
    expect(shareBody.safeParse({ key: "abc" }).success).toBe(false);
    expect(shareBody.parse({ key: " abcd " })).toEqual({ key: "abcd", newLink: false });
  });
});
