import { useState, type FormEvent } from "react";
import { healthOf, toProviderInput } from "../../lib/aiProviders";
import * as api from "../../services/api";
import { PROVIDER_LABELS, useLLMStore } from "../../store/useLLMStore";
import { toast } from "../../store/useToastStore";
import type { LLMProviderKind, LLMProviderSettings } from "../../types";
import { IconAlertCircle, IconRefresh } from "../icons";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";

/** Nobody in the usage order can answer: says so first, with the fix in the same place. */
export function AIOutage({
  providers,
  order,
  encryptionReady,
  onSaved,
  onEdit,
}: {
  providers: LLMProviderSettings[];
  order: LLMProviderKind[];
  encryptionReady: boolean;
  onSaved: (p: LLMProviderSettings) => void;
  onEdit: (kind: LLMProviderKind) => void;
}) {
  const health = useLLMStore((s) => s.health);
  const checkHealth = useLLMStore((s) => s.checkHealth);
  const inUse = order.map((kind) => providers.find((p) => p.provider === kind)!);
  const checking = inUse.some((p) => healthOf(p, health) === "checking");
  const rejected = inUse.find((p) => {
    const result = healthOf(p, health);
    return result && result !== "checking" && result.status === "auth_error";
  });
  const withoutKey = inUse.length ? undefined : providers.find((p) => p.enabled && p.requires_api_key && !p.api_key_set);
  const needsKey = encryptionReady ? (rejected ?? withoutKey) : undefined;

  const names = inUse.map((p) => p.label).join(" y ");
  const others = inUse.length > 1 ? " y el respaldo no responde" : "";
  const explanation = checking
    ? "Comprobando de nuevo…"
    : rejected
    ? `${rejected.vendor_label} no aceptó la API key de ${rejected.label}${others}.${needsKey ? " Pega una key vigente para volver a generar." : ""}`
    : inUse.length
      ? `${names} no ${inUse.length > 1 ? "responden" : "responde"}. La causa está en la lista; cuando la corrijas, comprueba de nuevo.`
      : needsKey
        ? `Falta la API key de ${needsKey.vendor_label}.`
        : "Todavía no hay ninguna IA en uso. Configura una o agrégala al orden.";

  const retry = () => inUse.forEach((p) => checkHealth(p.provider, p.default_model, true));

  return (
    <section aria-labelledby="ia-aviso" className="mb-8 rounded-xl border border-danger/40 bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 gap-3">
          <IconAlertCircle className="mt-0.5 h-6 w-6 shrink-0 text-danger" aria-hidden="true" />
          <div className="min-w-0" role="alert">
            <h2 id="ia-aviso" className="text-xl font-semibold text-fg">
              Los informes no se pueden generar
            </h2>
            <p className="mt-1.5 max-w-[68ch] text-sm text-fg-muted">{explanation}</p>
          </div>
        </div>
        {!needsKey &&
          (inUse.length ? (
            <Button variant="secondary" onClick={retry} loading={checking} icon={<IconRefresh className="h-4 w-4" />}>
              Comprobar de nuevo
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => onEdit("cloud")}>
              Configurar {PROVIDER_LABELS.cloud}
            </Button>
          ))}
      </div>
      {needsKey && <KeyForm key={needsKey.provider} provider={needsKey} onSaved={onSaved} />}
    </section>
  );
}

/** The key is tried first and only replaces the stored one when the provider accepts it. */
function KeyForm({ provider, onSaved }: { provider: LLMProviderSettings; onSaved: (p: LLMProviderSettings) => void }) {
  const checkHealth = useLLMStore((s) => s.checkHealth);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const input = { ...toProviderInput(provider), api_key: apiKey.trim() };
      const result = await api.testLLMProvider(provider.provider, input);
      if (result.status === "auth_error") {
        setError(result.detail || "El proveedor no aceptó esta API key.");
        return;
      }
      const saved = await api.saveLLMProvider(provider.provider, input, provider.origin === "app" ? provider.revision : undefined);
      onSaved(saved);
      toast(`API key de ${provider.label} guardada.`);
      await checkHealth(saved.provider, saved.default_model, true);
      useLLMStore.getState().load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la API key.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:pl-9">
      <Field label={`API key nueva de ${provider.vendor_label}`} error={error} className="min-w-0 flex-1">
        {(p) => (
          <input
            {...p}
            type="password"
            value={apiKey}
            onChange={(e) => {
              setApiKey(e.target.value);
              setError(null);
            }}
            autoComplete="new-password"
            className="field-input"
            disabled={busy}
          />
        )}
      </Field>
      <Button type="submit" size="lg" loading={busy} disabled={!apiKey.trim()} className="sm:mt-[26px]">
        Comprobar y guardar
      </Button>
    </form>
  );
}
