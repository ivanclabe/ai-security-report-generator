import { healthKey } from "../store/useLLMStore";
import type { LLMHealth, LLMProviderInput, LLMProviderKind, LLMProviderSettings, LLMRouting } from "../types";

export type HealthMap = Record<string, LLMHealth | "checking">;

export function toProviderInput(p: LLMProviderSettings): LLMProviderInput {
  return {
    vendor: p.vendor,
    enabled: p.enabled,
    base_url: p.base_url,
    api_key: "",
    clear_api_key: false,
    default_model: p.default_model,
    manual_models: p.manual_models,
    discovery_enabled: p.discovery_enabled,
    params: p.params,
  };
}

/** Enabled and with everything it needs to be called (whether it answers is its health). */
export function isUsable(p: LLMProviderSettings): boolean {
  return p.enabled && !!p.default_model && !!p.effective_base_url && (!p.requires_api_key || p.api_key_set);
}

export const healthOf = (p: LLMProviderSettings, health: HealthMap) => health[healthKey(p.provider, p.default_model)];

/** Before "Orden de uso", the app could have one fixed provider and no backup. */
export const hasFixedProvider = (routing: LLMRouting) => routing.default_provider !== "auto";

/** The providers in use, first to last. A fixed provider goes first: it is the one that answers. */
export function usageOrder(routing: LLMRouting, providers: LLMProviderSettings[]): LLMProviderKind[] {
  const order: LLMProviderKind[] =
    routing.default_provider === "auto" ? routing.auto_order : [routing.default_provider, ...routing.auto_order];
  const usable = new Set(providers.filter(isUsable).map((p) => p.provider));
  return [...new Set(order)].filter((kind) => usable.has(kind));
}

/** Who answers right now, and whether nobody can (null while a check that matters is pending). */
export function currentAnswer(
  routing: LLMRouting,
  providers: LLMProviderSettings[],
  health: HealthMap,
): { answering: LLMProviderKind | null; blocked: boolean | null } {
  const order = usageOrder(routing, providers);
  if (!order.length) return { answering: null, blocked: true };
  const switches = !hasFixedProvider(routing) && (routing.preflight_check || routing.runtime_fallback);
  for (const kind of switches ? order : order.slice(0, 1)) {
    const result = healthOf(providers.find((p) => p.provider === kind)!, health);
    if (!result || result === "checking" || result.unchecked) return { answering: null, blocked: null };
    if (result.ok) return { answering: kind, blocked: false };
  }
  return { answering: null, blocked: true };
}
