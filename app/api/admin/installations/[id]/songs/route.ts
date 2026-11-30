import { z } from "zod";
import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { installationSong, installation } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { MAX_ARRAY_INPUT } from "@/lib/validation";

const addBody = z
  .object({ songIds: z.array(z.string()).optional(), songId: z.string().optional() })
  .transform((b) => b.songIds || (b.songId ? [b.songId] : []))
  .pipe(
    z
      .array(z.string())
      .min(1, "songId or songIds is required")
      .max(MAX_ARRAY_INPUT, `Too many songs. Maximum ${MAX_ARRAY_INPUT} per request.`),
  );

export const POST = route(
  {
    label: "POST /api/admin/installations/[id]/songs",
    auth: { role: "admin" },
    params: idParams,
    body: addBody,
    failure: "Failed to add songs",
  },
  async ({ params: { id }, body: songIds }) => {
    const inst = await db.select().from(installation).where(eq(installation.id, id)).limit(1);
    if (inst.length === 0) throw new ApiError(404, "Installation not found");

    // Filter out songs that are already linked
    const existing = await db
      .select({ songId: installationSong.songId })
      .from(installationSong)
      .where(eq(installationSong.installationId, id));

    const existingSet = new Set(existing.map((e) => e.songId));
    const newSongIds = songIds.filter((sid) => !existingSet.has(sid));

    if (newSongIds.length > 0) {
      await db.insert(installationSong).values(newSongIds.map((songId) => ({ installationId: id, songId })));
    }

    return { added: newSongIds.length, skipped: songIds.length - newSongIds.length };
  },
);

export const DELETE = route(
  {
    label: "DELETE /api/admin/installations/[id]/songs",
    auth: { role: "admin" },
    params: idParams,
    body: z.object({ songId: z.string({ error: "songId is required" }).min(1, "songId is required") }),
    failure: "Failed to remove song",
  },
  async ({ params: { id }, body: { songId } }) => {
    const result = await db
      .delete(installationSong)
      .where(and(eq(installationSong.installationId, id), eq(installationSong.songId, songId)))
      .returning();
    if (result.length === 0) throw new ApiError(404, "Song not found in installation");
    return { success: true };
  },
);
