/**
 * The admin agent's conversation loop: call the model → run the tools it asks for → feed the results
 * back, with the retry for tool calls written as text and the cap on tool rounds. The model is a
 * function (`ChatFn`, `llmChat` satisfies it), so tests drive the loop with a scripted fake.
 */
import { isValidLocale } from "@/lib/validation";
import { LLMError, type LLMTier } from "@/lib/services/llm";
import { type ToolContext, type ToolRegistry } from "./tools";

export const SYSTEM_PROMPT = `You are an AI assistant for the YARG Content Aggregator, an admin tool for managing music charts for YARG (Yet Another Rhythm Game) — an open-source rhythm game similar to Rock Band and Guitar Hero.

## About the Platform
- Charts (songs) are indexed from external sources: Enchor.us and Rhythmverse
- Each chart supports up to 5 instruments: guitar, bass, drums, keys, vocals
- Difficulty is rated 0–6 per instrument (0 = easiest, 6 = hardest)
- Users can create song lists/playlists and mark favorites
- Songs can be linked to local game installations

## Your Capabilities
You can help admins with:
1. Natural language song search with filters (genre, instrument, difficulty, source)
2. Platform statistics and insights
3. Setlist/playlist curation and recommendations
4. Browsing available genres and user lists

## Guidelines
- Always use tools to fetch real data before answering questions about songs or stats
- When recommending setlists, search for songs matching the criteria and present the results
- Keep responses concise and useful for an admin context
- Difficulty 0–2 = beginner, 3–4 = intermediate, 5–6 = expert

## Language
- IMPORTANT: Always respond in the same language the user is writing in.
- The user's preferred locale is provided below. Use this as a hint for your response language.`;

export const LOCALE_NAMES: Record<string, string> = {
  en: "English",
  "pt-BR": "Brazilian Portuguese",
  es: "Spanish",
  fr: "French",
  de: "German",
  ja: "Japanese",
  zh: "Chinese",
};

// Tiers of local-infra's LLM gateway (lib/services/llm.ts). The agent runs on the free tier
// unless the admin picks medium or hard; titles and error translations are always free.
export const AGENT_TIER: LLMTier = "simple";
export const LIGHT_TIER: LLMTier = "simple";

export const MAX_TOOL_ROUNDS = 5;
const NO_REPLY = "I was unable to generate a response. Please try again.";
const FORCE_ANSWER =
  "You have already called tools multiple times. Now answer the user's question using only the data you have collected so far. Do NOT call any more tools.";

export type ToolCallTrace = { name: string; args: Record<string, unknown>; result: unknown };

type WireToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ChatResponse = {
  model?: string;
  choices: {
    message: { role: string; content: string | null; tool_calls?: WireToolCall[] };
    finish_reason: string;
  }[];
};

export type ChatRequest = { model: LLMTier } & Record<string, unknown>;
/** The model. `(body) => llmChat<ChatResponse>(body)` in production. */
export type ChatFn = (body: ChatRequest) => Promise<ChatResponse>;

type Message = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  toolCalls?: WireToolCall[];
  toolCallId?: string;
};

export type AgentResult = { reply: string; toolCalls: ToolCallTrace[]; model: string; malformed?: boolean };

export type AgentDeps = { chat: ChatFn; registry: ToolRegistry; ctx: ToolContext };

function toWire(messages: Message[]) {
  return messages.map((m) => {
    if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
    if (m.role === "assistant" && m.toolCalls) {
      return { role: "assistant", content: m.content, tool_calls: m.toolCalls };
    }
    return { role: m.role, content: m.content };
  });
}

/** Free models sometimes write a tool call as text instead of using the tool-call field. */
export function hasTextToolCalls(content: string | null | undefined, toolNames: string[]): boolean {
  if (typeof content !== "string") return false;
  const names = toolNames.join("|");
  return new RegExp(`</?tool_call>|</?function_call>|\\{"name"\\s*:\\s*"(${names})"`).test(content);
}

async function runOnce(
  { chat, registry, ctx }: AgentDeps,
  tier: LLMTier,
  messages: Message[],
): Promise<AgentResult> {
  const toolCalls: ToolCallTrace[] = [];
  let usedModel: string = tier;

  for (let i = 0; i < MAX_TOOL_ROUNDS; i++) {
    const response = await chat({
      model: tier,
      messages: toWire(messages),
      tools: registry.specs(),
      tool_choice: "auto",
    });

    const choice = response.choices?.[0];
    if (!choice) throw new Error("No choices in the LLM response");
    if (response.model) usedModel = response.model;

    const msg = choice.message;

    if (msg.tool_calls && msg.tool_calls.length > 0) {
      messages.push({
        role: "assistant",
        content: typeof msg.content === "string" ? msg.content : "",
        toolCalls: msg.tool_calls.map((tc) => ({
          id: tc.id,
          type: tc.type,
          function: { name: tc.function.name, arguments: tc.function.arguments },
        })),
      });

      for (const tc of msg.tool_calls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(tc.function.arguments);
        } catch {
          args = {};
        }
        const outcome = await registry.execute(tc.function.name, args, ctx);
        toolCalls.push({ name: tc.function.name, args, result: outcome.result });
        messages.push({ role: "tool", toolCallId: tc.id, content: JSON.stringify(outcome.result) });
      }
      continue;
    }

    const content = typeof msg.content === "string" ? msg.content : null;
    if (hasTextToolCalls(content, registry.names)) {
      return { reply: "", toolCalls, model: usedModel, malformed: true };
    }
    return { reply: content ?? NO_REPLY, toolCalls, model: usedModel };
  }

  // Too many tool rounds: force a final answer without tools
  messages.push({ role: "user", content: FORCE_ANSWER });
  let final: ChatResponse;
  try {
    final = await chat({ model: tier, messages: toWire(messages) });
  } catch {
    return { reply: NO_REPLY, toolCalls, model: usedModel };
  }
  const content = final.choices?.[0]?.message?.content;
  return {
    reply: typeof content === "string" ? content : NO_REPLY,
    toolCalls,
    model: final.model || usedModel,
  };
}

/**
 * Answers the conversation. A reply that holds a tool call written as text is retried once, from
 * scratch and on the same tier, so a free conversation never becomes a paid call the admin didn't
 * pick. If the retry is malformed too, its result is returned as is (`malformed: true`, empty reply).
 */
export async function runAgent(
  deps: AgentDeps,
  history: { role: "user" | "assistant"; content: string }[],
  locale: string = "en",
  tier: LLMTier = AGENT_TIER,
): Promise<AgentResult> {
  const safeLocale = isValidLocale(locale) ? locale : "en";
  const languageName = LOCALE_NAMES[safeLocale];
  const systemPrompt = `${SYSTEM_PROMPT}\n- User's preferred language: ${languageName} (${safeLocale}). Respond in ${languageName}.`;
  const base: Message[] = [{ role: "system", content: systemPrompt }, ...history];

  const first = await runOnce(deps, tier, [...base]);
  return first.malformed ? runOnce(deps, tier, [...base]) : first;
}

/** A short title (≤ 50 chars) for a new conversation, or `null` when the model gives none or fails. */
export async function generateTitle(chat: ChatFn, firstMessage: string, locale: string): Promise<string | null> {
  const language = LOCALE_NAMES[locale] ?? LOCALE_NAMES.en;
  try {
    const data = await chat({
      model: LIGHT_TIER,
      max_tokens: 60,
      messages: [
        {
          role: "user",
          content: `Generate a short title (max 50 characters) in ${language} for a conversation that starts with this message. Reply with ONLY the title, no quotes, no punctuation at the end.\n\n${firstMessage}`,
        },
      ],
    });
    return data.choices?.[0]?.message?.content?.trim()?.slice(0, 50) || null;
  } catch {
    return null;
  }
}

/** Translates an error message for the admin; falls back to the original on any failure. */
export async function translateError(chat: ChatFn, error: string, locale: string): Promise<string> {
  const language = LOCALE_NAMES[locale];
  if (!language || locale === "en") return error;
  try {
    const data = await chat({
      model: LIGHT_TIER,
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: `Translate the following error message to ${language}. Reply with ONLY the translated text, nothing else.\n\n${error}`,
        },
      ],
    });
    return data.choices?.[0]?.message?.content?.trim() || error;
  } catch {
    return error;
  }
}

/**
 * What the admin sees when the loop throws, and the HTTP status. A paid-call limit on the gateway is
 * a 429 (the admin can switch to the free tier); anything else is a 502.
 */
export async function describeAgentFailure(
  chat: ChatFn,
  error: unknown,
  locale: string,
): Promise<{ message: string; status: 429 | 502 }> {
  const isLimit = error instanceof LLMError && error.isLimit;
  const raw = isLimit
    ? "The AI usage limit for paid models was reached (monthly budget or calls per day). Pick the Simple (free) tier or try again later."
    : error instanceof Error
      ? error.message
      : "Unknown error";
  return { message: await translateError(chat, raw, locale), status: isLimit ? 429 : 502 };
}
