import { z } from "zod";
import { route } from "@/lib/api/route";
import { matchExternalTracks } from "@/services/platforms/match-response";
import {
  SOURCE_IDS,
  getPlaylistSource,
  requireSourceContext,
} from "@/services/platforms/playlist-sources";

export const POST = route(
  {
    label: "POST /api/import/match",
    auth: "user",
    body: z.object({
      provider: z.enum(SOURCE_IDS, { error: "Invalid provider" }),
      playlistId: z
        .string({ error: "Missing provider or playlistId" })
        .min(1, "Missing provider or playlistId"),
      username: z.string().optional(),
    }),
    failure: "Failed to match playlist",
  },
  async ({ user, body }) => {
    const source = getPlaylistSource(body.provider);
    const ctx = await requireSourceContext(source, user.id, {
      username: body.username,
    });
    return matchExternalTracks(await source.readTracks(ctx, body.playlistId));
  },
);
