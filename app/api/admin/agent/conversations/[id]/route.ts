import { route, ApiError } from "@/lib/api/route";
import { idParams } from "@/lib/api/schemas";
import { db } from "@/lib/db";
import { agentConversation, agentMessage } from "@/lib/db/schema";
import { eq, and, asc } from "drizzle-orm";

export const GET = route(
  { label: "GET /api/admin/agent/conversations/[id]", auth: { role: "admin" }, params: idParams },
  async ({ user, params: { id } }) => {
    const conversation = await db
      .select()
      .from(agentConversation)
      .where(and(eq(agentConversation.id, id), eq(agentConversation.userId, user.id)))
      .limit(1);

    if (!conversation[0]) throw new ApiError(404, "Conversation not found");

    const messages = await db
      .select()
      .from(agentMessage)
      .where(eq(agentMessage.conversationId, id))
      .orderBy(asc(agentMessage.createdAt));

    return {
      conversation: conversation[0],
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        model: m.model,
        toolCalls: m.toolCalls ? JSON.parse(m.toolCalls) : undefined,
        createdAt: m.createdAt,
      })),
    };
  },
);

export const DELETE = route(
  { label: "DELETE /api/admin/agent/conversations/[id]", auth: { role: "admin" }, params: idParams },
  async ({ user, params: { id } }) => {
    const conversation = await db
      .select({ id: agentConversation.id })
      .from(agentConversation)
      .where(and(eq(agentConversation.id, id), eq(agentConversation.userId, user.id)))
      .limit(1);

    if (!conversation[0]) throw new ApiError(404, "Conversation not found");

    await db.delete(agentConversation).where(eq(agentConversation.id, id));
    return { success: true };
  },
);
