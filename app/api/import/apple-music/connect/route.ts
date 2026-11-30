import { z } from "zod";
import { route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { account } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "crypto";

// Music user tokens are valid for up to 6 months
const MUSIC_USER_TOKEN_TTL_MS = 15552000 * 1000;

export const POST = route(
  {
    label: "POST /api/import/apple-music/connect",
    auth: "user",
    body: z.object({
      musicUserToken: z
        .string({ error: "Missing musicUserToken" })
        .min(1, "Missing musicUserToken"),
    }),
    failure: "Failed to connect Apple Music",
  },
  async ({ user: authUser, body: { musicUserToken } }) => {
    const expiresAt = new Date(Date.now() + MUSIC_USER_TOKEN_TTL_MS);

    const [existing] = await db
      .select()
      .from(account)
      .where(
        and(eq(account.userId, authUser.id), eq(account.providerId, "apple")),
      )
      .limit(1);

    if (existing) {
      await db
        .update(account)
        .set({
          accessToken: musicUserToken,
          accessTokenExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(account.id, existing.id));
    } else {
      await db.insert(account).values({
        id: randomUUID(),
        userId: authUser.id,
        accountId: authUser.id,
        providerId: "apple",
        accessToken: musicUserToken,
        accessTokenExpiresAt: expiresAt,
      });
    }

    return { ok: true };
  },
);
