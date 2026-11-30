import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { db } from "@/lib/db";
import { userProfile } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { ListService } from "@/lib/services/list";

export const GET = route(
  {
    label: "GET /api/users/[username]",
    auth: "public", // public profile
    params: z.object({ username: z.string() }),
    failure: "Failed to fetch user",
  },
  async ({ params: { username } }) => {
    const profileResult = await db.select().from(userProfile).where(eq(userProfile.displayName, username)).limit(1);
    const profile = profileResult[0];

    if (!profile) throw new ApiError(404, "User not found");

    const lists = await ListService.getPublicLists(profile.userId);

    return {
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      createdAt: profile.createdAt,
      lists: lists.map((list) => ({
        id: list.id,
        name: list.name,
        slug: list.slug,
        songCount: list.itemCount,
      })),
    };
  },
);
