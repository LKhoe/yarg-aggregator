import { z } from "zod";
import type { MusicPlatform } from "@/types";
import {
  searchDeezer,
  searchSpotify,
  searchYouTube,
  searchSoundCloud,
} from "@/services/platforms";
import { route, ApiError } from "@/lib/api/route";

const VALID_PLATFORMS: MusicPlatform[] = [
  "deezer",
  "spotify",
  "youtube",
  "soundcloud",
];

const PLATFORM_ENV_KEYS: Record<MusicPlatform, string[]> = {
  deezer: [], // No auth required
  spotify: ["SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"],
  youtube: ["YOUTUBE_API_KEY"],
  soundcloud: ["SOUNDCLOUD_CLIENT_ID"],
};

function isPlatformConfigured(platform: MusicPlatform): boolean {
  const keys = PLATFORM_ENV_KEYS[platform];
  if (keys.length === 0) return true;
  return keys.every((key) => !!process.env[key]);
}

export const GET = route(
  {
    label: "GET /api/music/platforms",
    auth: "user",
    query: z
      .object({
        song: z.string().trim().optional(),
        artist: z.string().trim().optional(),
        platform: z.string().optional(),
      })
      .refine((q) => q.song && q.platform, "song and platform are required"),
    failure: "Failed to search platform",
  },
  async ({ query }) => {
    const song = query.song!;
    const platform = query.platform as MusicPlatform;

    if (!VALID_PLATFORMS.includes(platform)) throw new ApiError(400, "Invalid platform");

    if (!isPlatformConfigured(platform)) return { result: null, configured: false };

    const searchers: Record<MusicPlatform, (song: string, artist: string) => ReturnType<typeof searchDeezer>> = {
      deezer: searchDeezer,
      spotify: searchSpotify,
      youtube: searchYouTube,
      soundcloud: searchSoundCloud,
    };

    const result = await searchers[platform](song, query.artist || "");

    return { result, configured: true };
  },
);
