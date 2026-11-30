import { z } from "zod";
import { route } from "@/lib/api/route";
import {
  SOURCE_IDS,
  getPlaylistSource,
  requireSourceContext,
} from "@/services/platforms/playlist-sources";

export const GET = route(
  {
    label: "GET /api/import/playlists",
    auth: "user",
    query: z.object({
      provider: z.enum(SOURCE_IDS, { error: "Invalid provider" }),
      username: z.string().optional(),
    }),
    failure: "Failed to fetch playlists",
  },
  async ({ user, query }) => {
    const source = getPlaylistSource(query.provider);
    const ctx = await requireSourceContext(source, user.id, {
      username: query.username,
    });
    return source.listPlaylists(ctx);
  },
);
