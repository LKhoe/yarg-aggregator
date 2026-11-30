import { route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { agentConversation } from "@/lib/db/schema";
import { eq, desc } from "drizzle-orm";

export const GET = route(
  { label: "GET /api/admin/agent/conversations", auth: { role: "admin" } },
  async ({ user }) => {
    const conversations = await db
      .select({
        id: agentConversation.id,
        title: agentConversation.title,
        model: agentConversation.model,
        createdAt: agentConversation.createdAt,
        updatedAt: agentConversation.updatedAt,
      })
      .from(agentConversation)
      .where(eq(agentConversation.userId, user.id))
      .orderBy(desc(agentConversation.updatedAt));

    return { conversations };
  },
);
