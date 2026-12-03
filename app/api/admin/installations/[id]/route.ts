import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { installation, installationSong, song, artist } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { deleteInstallation } from "@/services/songs/installed";
import { ExploreService } from "@/lib/services/explore";

export const GET = route(
  {
    label: "GET /api/admin/installations/[id]",
    auth: { role: "admin" },
    params: idParams,
    failure: "Failed to fetch installation",
  },
  async ({ params: { id } }) => {
    const result = await db.select().from(installation).where(eq(installation.id, id)).limit(1);
    if (result.length === 0) throw new ApiError(404, "Installation not found");

    const songs = await db
      .select({
        id: installationSong.id,
        songId: song.id,
        title: song.title,
        artistName: artist.name,
        installedAt: installationSong.installedAt,
      })
      .from(installationSong)
      .innerJoin(song, eq(installationSong.songId, song.id))
      .innerJoin(artist, eq(song.artistId, artist.id))
      .where(eq(installationSong.installationId, id));

    return { installation: result[0], songs };
  },
);

export const PATCH = route(
  {
    label: "PATCH /api/admin/installations/[id]",
    auth: { role: "admin" },
    params: idParams,
    body: z.object({ name: z.string({ error: "Name is required" }).trim().min(1, "Name is required") }),
    failure: "Failed to update installation",
  },
  async ({ params: { id }, body }) => {
    const result = await db
      .update(installation)
      .set({ name: body.name, updatedAt: new Date() })
      .where(eq(installation.id, id))
      .returning();
    if (result.length === 0) throw new ApiError(404, "Installation not found");
    return { installation: result[0] };
  },
);

export const DELETE = route(
  {
    label: "DELETE /api/admin/installations/[id]",
    auth: { role: "admin" },
    params: idParams,
    failure: "Failed to delete installation",
  },
  async ({ params: { id } }) => {
    const result = await deleteInstallation(id);
    if (!result) throw new ApiError(404, "Installation not found");
    if (result.deletedSongs > 0) await ExploreService.invalidate();
    return { success: true, deletedSongs: result.deletedSongs };
  },
);
