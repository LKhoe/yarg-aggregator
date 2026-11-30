import { route } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { songListItem } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export const GET = route(
  {
    label: "GET /api/admin/lists/[id]/songs",
    auth: { role: "admin" },
    params: idParams,
    failure: "Failed to fetch list songs",
  },
  async ({ params: { id } }) => {
    const items = await db
      .select({ songId: songListItem.songId })
      .from(songListItem)
      .where(eq(songListItem.listId, id));
    return { songIds: items.map((item) => item.songId) };
  },
);
