import { route, ApiError } from "@/lib/api/route";
import { isLLMConfigured, listLLMTiers, type LLMTier } from "@/lib/services/llm";

export type AgentModel = {
  id: string;
  name: string;
};

// The picker offers the gateway's tiers; the first one is preselected
const ORDER: LLMTier[] = ["simple", "medium", "hard"];
const LABELS: Record<LLMTier, string> = {
  simple: "Simple (free)",
  medium: "Medium (cheap)",
  hard: "Hard (best, pricier)",
};

export const GET = route({ label: "GET /api/admin/agent/models", auth: { role: "admin" } }, async () => {
  if (!isLLMConfigured()) throw new ApiError(503, "LLM_BASE_URL / LLM_API_KEY are not configured");

  const tiers = await listLLMTiers();
  const models: AgentModel[] = ORDER.flatMap((id) => {
    const tier = tiers.find((t) => t.id === id);
    return tier ? [{ id, name: `${LABELS[id]} · ${tier.models[0] ?? tier.fallback ?? ""}` }] : [];
  });

  return { models };
});
