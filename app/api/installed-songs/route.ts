import { z } from "zod";
import { ExploreService } from "@/lib/services/explore";
import { songsChanged } from "@/lib/explore-cache";
import { route } from "@/lib/api/route";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import {
  processSerializedInstalledSongs,
  type InstallationInfo,
  type InstalledSongsStats,
} from "@/services/songs/installed";
import { type SerializedSongEntry } from "@/services/songs/serialization";

const MAX_INSTALLATION_NAME_LENGTH = 100;
const MAX_INSTALLATION_PATH_LENGTH = 500;

export interface ImportInstalledSongsRequest {
  installation: InstallationInfo;
  songs: SerializedSongEntry[];
}

export interface ImportInstalledSongsResponse {
  success: boolean;
  stats?: InstalledSongsStats;
  error?: string;
}

const MAX_SONGS_PER_REQUEST = 10000;

const NAME_ERROR = `Installation name must be between 1 and ${MAX_INSTALLATION_NAME_LENGTH} characters`;
const PATH_ERROR = `Installation path must be at most ${MAX_INSTALLATION_PATH_LENGTH} characters`;

const body = z.object({
  installation: z.object(
    {
      id: z.string().optional(),
      name: z
        .string({ error: NAME_ERROR })
        .refine((n) => n.trim().length > 0, NAME_ERROR)
        .refine((n) => n.length <= MAX_INSTALLATION_NAME_LENGTH, NAME_ERROR),
      path: z.string({ error: PATH_ERROR }).max(MAX_INSTALLATION_PATH_LENGTH, PATH_ERROR).optional(),
    },
    { error: NAME_ERROR },
  ),
  songs: z
    .array(z.custom<SerializedSongEntry>(), { error: "Songs must be an array" })
    .max(MAX_SONGS_PER_REQUEST, `Too many songs. Maximum ${MAX_SONGS_PER_REQUEST} per request.`),
});

export const POST = route(
  {
    label: "POST /api/installed-songs",
    auth: "user",
    rateLimit: RATE_LIMIT_POLICIES.installedSongs,
    rateLimitMessage: "Too many requests. Please wait before uploading again.",
    body,
    failure: "Failed to import installed songs",
  },
  async ({ body }): Promise<ImportInstalledSongsResponse> => {
    const stats = await processSerializedInstalledSongs(body.installation, body.songs);
    if (songsChanged(stats)) await ExploreService.invalidate();
    return { success: true, stats };
  },
);
