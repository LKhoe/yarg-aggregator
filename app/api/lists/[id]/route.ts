import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { ListService } from "@/lib/services/list";

export const GET = route(
  { label: "GET /api/lists/[id]", auth: "optional", params: idParams, failure: "Failed to fetch list" },
  async ({ user, params: { id: listId } }) => {
    const list = await ListService.getListById(listId, user?.id);

    if (!list) throw new ApiError(404, "List not found");

    return {
      id: list.id,
      name: list.name,
      slug: list.slug,
      isFavorites: list.isFavorites,
      isPublic: list.isPublic,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
      items: list.items.map((item) => ({
        id: item.id,
        addedAt: item.addedAt,
        song: {
          id: item.song.id,
          title: item.song.title,
          artist: item.song.artist.name,
          album: item.song.album?.name ?? null,
          albumImageUrl: item.song.albumImageUrl,
          downloadUrls: item.song.downloadUrls,
          vocalParts: item.song.vocalParts ?? null,
          instruments: {
            drums: item.song.diffDrums ?? null,
            bass: item.song.diffBass ?? null,
            guitar: item.song.diffGuitar ?? null,
            keys: item.song.diffKeys ?? null,
            vocals: item.song.diffVocals ?? null,
          },
        },
      })),
    };
  },
);

const NAME_ERROR = "Name must be between 1 and 50 characters";

export const PATCH = route(
  {
    label: "PATCH /api/lists/[id]",
    auth: "user",
    params: idParams,
    body: z.object({
      name: z.string({ error: NAME_ERROR }).min(1, NAME_ERROR).max(50, NAME_ERROR).optional(),
      isPublic: z.boolean().optional(),
    }),
    failure: "Failed to update list",
  },
  async ({ user, params: { id: listId }, body }) => {
    const updated = await ListService.updateList(listId, user.id, body);

    if (!updated) throw new ApiError(404, "List not found");

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      isFavorites: updated.isFavorites,
      isPublic: updated.isPublic,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  },
);

export const DELETE = route(
  { label: "DELETE /api/lists/[id]", auth: "user", params: idParams, failure: "Failed to delete list" },
  async ({ user, params: { id: listId } }) => {
    const success = await ListService.deleteList(listId, user.id);

    if (!success) throw new ApiError(404, "List not found or cannot be deleted");

    return { success: true };
  },
);
