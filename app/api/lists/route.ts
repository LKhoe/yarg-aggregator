import { z } from "zod";
import { route } from "@/lib/api/route";
import { ListService } from "@/lib/services/list";

const NAME_ERROR = "Name must be between 1 and 50 characters";

export const GET = route({ label: "GET /api/lists", auth: "user", failure: "Failed to fetch lists" }, async ({ user }) => {
  const [lists, covers] = await Promise.all([
    ListService.getUserLists(user.id),
    ListService.getUserListCovers(user.id),
  ]);

  return lists.map((list) => ({
    id: list.id,
    name: list.name,
    slug: list.slug,
    isFavorites: list.isFavorites,
    isPublic: list.isPublic,
    itemCount: list.itemCount,
    covers: covers.get(list.id) ?? [],
    createdAt: list.createdAt,
    updatedAt: list.updatedAt,
  }));
});

export const POST = route(
  {
    label: "POST /api/lists",
    auth: "user",
    body: z.object({
      name: z.string({ error: NAME_ERROR }).min(1, NAME_ERROR).max(50, NAME_ERROR),
      isPublic: z.boolean().default(true),
    }),
    failure: "Failed to create list",
  },
  async ({ user, body }) => {
    const list = await ListService.createList(user.id, body.name, body.isPublic);

    return {
      id: list.id,
      name: list.name,
      slug: list.slug,
      isFavorites: list.isFavorites,
      isPublic: list.isPublic,
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
    };
  },
);
