import { NextResponse } from "next/server";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { route, ApiError } from "@/lib/api/route";
import { db } from "@/lib/db";
import { agentConversation, agentMessage } from "@/lib/db/schema";
import { RATE_LIMIT_POLICIES } from "@/lib/services/rate-limit";
import { isValidLocale } from "@/lib/validation";
import { isLLMConfigured, isLLMTier, llmChat } from "@/lib/services/llm";
import { dbToolContext } from "@/lib/agent/context";
import { agentTools } from "@/lib/agent/tools";
import {
  AGENT_TIER,
  describeAgentFailure,
  generateTitle,
  runAgent,
  type ChatFn,
  type ChatResponse,
} from "@/lib/agent/loop";

const chat: ChatFn = (body) => llmChat<ChatResponse>(body);

const bodySchema = z.object({
  message: z.string({ error: "message is required" }).trim().min(1, "message is required"),
  conversationId: z.string().optional(),
  // Unknown values fall back to the defaults instead of failing the request
  locale: z.unknown().optional().transform((v) => (isValidLocale(v) ? v : "en")),
  model: z.unknown().optional().transform((v) => (isLLMTier(v) ? v : AGENT_TIER)),
});

export const POST = route(
  {
    label: "POST /api/admin/agent",
    auth: { role: "admin" },
    rateLimit: RATE_LIMIT_POLICIES.agent,
    rateLimitMessage: "Too many requests. Please wait before sending more messages.",
    body: bodySchema,
    failure: "Failed to process the agent message",
  },
  async ({ user, body }) => {
    const { message, conversationId: existingConvId, locale, model: tier } = body;

    if (!isLLMConfigured()) {
      throw new ApiError(503, "LLM_BASE_URL / LLM_API_KEY are not configured");
    }

    // Resolve or create the conversation
    let conversationId = existingConvId;
    let isFirstMessage = false;

    if (conversationId) {
      const [conv] = await db
        .select({ id: agentConversation.id })
        .from(agentConversation)
        .where(and(eq(agentConversation.id, conversationId), eq(agentConversation.userId, user.id)))
        .limit(1);
      if (!conv) throw new ApiError(404, "Conversation not found");
    } else {
      const [conv] = await db
        .insert(agentConversation)
        .values({ userId: user.id, model: tier })
        .returning({ id: agentConversation.id });
      conversationId = conv.id;
      isFirstMessage = true;
    }

    await db.insert(agentMessage).values({ conversationId, role: "user", content: message });

    const rows = await db
      .select({ role: agentMessage.role, content: agentMessage.content })
      .from(agentMessage)
      .where(eq(agentMessage.conversationId, conversationId))
      .orderBy(asc(agentMessage.createdAt));
    const history = rows.map((m) => ({
      role: m.role === "user" ? ("user" as const) : ("assistant" as const),
      content: m.content,
    }));

    try {
      const result = await runAgent({ chat, registry: agentTools, ctx: dbToolContext }, history, locale, tier);

      await db.insert(agentMessage).values({
        conversationId,
        role: "assistant",
        content: result.reply,
        model: result.model,
        toolCalls: result.toolCalls.length > 0 ? JSON.stringify(result.toolCalls) : null,
      });
      await db
        .update(agentConversation)
        .set({ model: result.model, updatedAt: new Date() })
        .where(eq(agentConversation.id, conversationId));

      // Title of a new conversation (fire-and-forget)
      if (isFirstMessage) {
        const id = conversationId;
        void generateTitle(chat, message, locale)
          .then((title) =>
            title
              ? db
                  .update(agentConversation)
                  .set({ title, updatedAt: new Date() })
                  .where(eq(agentConversation.id, id))
              : undefined,
          )
          .catch(() => {});
      }

      return { reply: result.reply, toolCalls: result.toolCalls, model: result.model, conversationId };
    } catch (e) {
      const { message: error, status } = await describeAgentFailure(chat, e, locale);
      return NextResponse.json({ error }, { status });
    }
  },
);
