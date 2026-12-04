import { route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { installation, installationSong } from "@/lib/db/schema";
import { eq, count, desc } from "drizzle-orm";

export const GET = route(
  { label: "GET /api/admin/installations", auth: { role: "admin" }, failure: "Failed to fetch installations" },
  async () => {
    const installations = await db
      .select({
        id: installation.id,
        name: installation.name,
        path: installation.path,
        isDefault: installation.isDefault,
        createdAt: installation.createdAt,
        updatedAt: installation.updatedAt,
        songCount: count(installationSong.id),
      })
      .from(installation)
      .leftJoin(installationSong, eq(installation.id, installationSong.installationId))
      .groupBy(installation.id)
      .orderBy(desc(installation.createdAt));

    return { installations };
  },
);
