import { describe, it, expect } from "vitest";
import { eventBody, mediaPatchBody, shareBody, videoUploadBody } from "./gameplay-schemas";
import { MAX_VIDEO_BYTES } from "@/lib/gameplay";

describe("eventBody", () => {
  const base = { locationName: " Bar do Zé ", date: "2026-12-06" };

  it("accepts the form's body, with empty optional fields as null", () => {
    const r = eventBody.parse({ ...base, description: "", latitude: null, longitude: null });
    expect(r).toMatchObject({ locationName: "Bar do Zé", date: "2026-12-06", description: null, latitude: null });
  });

  it("needs a place and a date", () => {
    expect(eventBody.safeParse({ ...base, locationName: "  " }).success).toBe(false);
    expect(eventBody.safeParse({ ...base, locationName: null }).success).toBe(false);
    expect(eventBody.safeParse({ date: base.date }).success).toBe(false);
    expect(eventBody.safeParse({ locationName: "x" }).success).toBe(false);
    expect(eventBody.safeParse({ ...base, locationName: "x".repeat(201) }).success).toBe(false);
  });

  it("needs a place name even with a map pin", () => {
    const pin = { latitude: -23.5, longitude: -46.6 };
    expect(eventBody.safeParse({ ...base, ...pin, locationName: "" }).success).toBe(false);
    expect(eventBody.safeParse({ ...base, ...pin }).success).toBe(true);
  });

  it("ignores a title sent by an old client", () => {
    expect(eventBody.parse({ ...base, title: "Party" })).not.toHaveProperty("title");
  });

  it("takes a calendar day only, and ignores a time sent by an old client", () => {
    expect(eventBody.safeParse({ ...base, date: "2026-12-06T20:00:00.000Z" }).success).toBe(false);
    expect(eventBody.safeParse({ ...base, date: "2026-02-30" }).success).toBe(false);
    expect(eventBody.safeParse({ ...base, date: "" }).success).toBe(false);
    expect(eventBody.parse({ ...base, startsAt: "x", endsAt: "y" })).not.toHaveProperty("endsAt");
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
