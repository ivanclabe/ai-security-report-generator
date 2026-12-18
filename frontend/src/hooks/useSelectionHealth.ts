import { useEffect } from "react";
import { healthKey, useLLMStore } from "../store/useLLMStore";
import type { LLMProviderKind } from "../types";

/** Whether the AI the user has selected can run right now (the catalog is loaded by AppShell).
 *  In Auto it follows the order: a provider that does not answer gives way to the next one. */
export function useSelectionHealth() {
  const catalog = useLLMStore((s) => s.catalog);
  const selection = useLLMStore((s) => s.selection);
  const healthMap = useLLMStore((s) => s.health);
  const checkHealth = useLLMStore((s) => s.checkHealth);

  const auto = selection.provider === "auto";
  const modelOf = (kind?: LLMProviderKind) =>
    (auto ? null : selection.model) || catalog?.providers.find((p) => p.provider === kind)?.default_model || "";
  const routing = catalog?.routing;
  const candidates = routing?.auto_candidates ?? [];
  const reachable = routing?.preflight_check || routing?.runtime_fallback ? candidates : candidates.slice(0, 1);
  const answers = (kind: LLMProviderKind) => {
    const result = healthMap[healthKey(kind, modelOf(kind))];
    return result === undefined || result === "checking" || result.ok;
  };
  const target: LLMProviderKind | undefined =
    selection.provider === "auto" ? (reachable.find(answers) ?? reachable[0]) : selection.provider;
  const model = modelOf(target);
  const health = target ? healthMap[healthKey(target, model)] : undefined;

  useEffect(() => {
    if (catalog && target && health === undefined) checkHealth(target, model);
  }, [catalog, target, model, health, checkHealth]);

  return { target, model, health };
}
