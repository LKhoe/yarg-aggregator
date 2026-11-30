import { z } from "zod";
import { route } from "@/lib/api/route";
import { ListService } from "@/lib/services/list";

const SONG_ID_ERROR = "Song ID is required";
const songId = z.string({ error: SONG_ID_ERROR }).min(1, SONG_ID_ERROR);

export const POST = route(
  {
    label: "POST /api/favorites",
    auth: "user",
    body: z.object({ songId }),
    failure: "Failed to toggle favorite",
  },
  async ({ user, body }) => {
    const isFavorited = await ListService.toggleFavorite(user.id, body.songId);
    return { songId: body.songId, isFavorited };
  },
);

export const GET = route(
  {
    label: "GET /api/favorites",
    auth: "user",
    query: z.object({ songId }),
    failure: "Failed to check favorite",
  },
  async ({ user, query }) => {
    const isFavorited = await ListService.isSongInFavorites(user.id, query.songId);
    return { songId: query.songId, isFavorited };
  },
);
