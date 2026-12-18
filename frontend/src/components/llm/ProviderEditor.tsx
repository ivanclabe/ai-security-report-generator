import { useState } from "react";
import { toProviderInput } from "../../lib/aiProviders";
import { formatDateTime } from "../../lib/format";
import * as api from "../../services/api";
import { useLLMStore } from "../../store/useLLMStore";
import { toast } from "../../store/useToastStore";
import type { LLMHealth, LLMParams, LLMProviderInput, LLMProviderSettings, LLMVendorOption } from "../../types";
import { IconEye, IconEyeOff, IconRefresh } from "../icons";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Disclosure } from "../ui/Disclosure";
import { Field, Switch } from "../ui/Field";
import { StatusDot } from "../ui/StatusDot";

const numberOrNull = (value: string) => (value.trim() === "" ? null : Number(value));

function ParamsEditor({ params, onChange, disabled }: { params: LLMParams; onChange: (p: LLMParams) => void; disabled: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label="Temperatura" optional hint="0 a 2. Vacío = la del proveedor.">
        {(p) => (
          <input {...p} type="number" step="0.1" min={0} max={2} disabled={disabled} value={params.temperature ?? ""}
            onChange={(e) => onChange({ ...params, temperature: numberOrNull(e.target.value) })} className="field-input" />
        )}
      </Field>
      <Field label="Max tokens" optional>
        {(p) => (
          <input {...p} type="number" min={1} disabled={disabled} value={params.max_tokens ?? ""}
            onChange={(e) => onChange({ ...params, max_tokens: numberOrNull(e.target.value) })} className="field-input" />
        )}
      </Field>
      <Field label="Top P" optional hint="Ignorado si el proveedor no lo admite.">
        {(p) => (
          <input {...p} type="number" step="0.05" min={0} max={1} disabled={disabled} value={params.top_p ?? ""}
            onChange={(e) => onChange({ ...params, top_p: numberOrNull(e.target.value) })} className="field-input" />
        )}
      </Field>
      <Field label="Tiempo de espera (s)">
        {(p) => (
          <input {...p} type="number" min={1} max={900} disabled={disabled} value={params.timeout_seconds}
            onChange={(e) => onChange({ ...params, timeout_seconds: Number(e.target.value) })} className="field-input" />
        )}
      </Field>
      <Field label="Ventana de contexto" optional hint="Tokens. Informativo para modelos locales.">
        {(p) => (
          <input {...p} type="number" min={512} disabled={disabled} value={params.context_window ?? ""}
            onChange={(e) => onChange({ ...params, context_window: numberOrNull(e.target.value) })} className="field-input" />
        )}
      </Field>
      <Field label="Salida estructurada" hint="Cómo se pide JSON a servidores compatibles con OpenAI.">
        {(p) => (
          <select {...p} disabled={disabled} value={params.structured_output}
            onChange={(e) => onChange({ ...params, structured_output: e.target.value as LLMParams["structured_output"] })}
            className="field-input">
            <option value="auto">Automático</option>
            <option value="json_schema">JSON Schema</option>
            <option value="function_calling">Function calling</option>
            <option value="json_mode">JSON mode</option>
          </select>
        )}
      </Field>
    </div>
  );
}

/** The settings of one provider, inside its row. What everyone needs is in sight; the rest is in "Más opciones". */
export function ProviderEditor({
  provider,
  vendors,
  encryptionReady,
  onSaved,
  onRemove,
}: {
  provider: LLMProviderSettings;
  vendors: LLMVendorOption[];
  encryptionReady: boolean;
  onSaved: (p: LLMProviderSettings) => void;
  /** Takes it out of the usage order; absent when it is not in it. */
  onRemove?: () => void;
}) {
  // opening a disabled provider means wanting to use it: saving enables it (the button says so)
  const [form, setForm] = useState<LLMProviderInput>({ ...toProviderInput(provider), enabled: true });
  const [models, setModels] = useState<string[]>(provider.models);
  const [manualText, setManualText] = useState(provider.manual_models.join("\n"));
  const [customModel, setCustomModel] = useState(!provider.models.includes(provider.default_model) && !!provider.default_model);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState<"test" | "save" | "models" | null>(null);
  const [tested, setTested] = useState<LLMHealth | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const checkHealth = useLLMStore((s) => s.checkHealth);
  const kind = provider.provider;
  const vendor = vendors.find((v) => v.vendor === form.vendor);
  const keyInSight = !!vendor?.requires_api_key || provider.api_key_set || tested?.status === "auth_error";

  const set = <K extends keyof LLMProviderInput>(key: K, value: LLMProviderInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setMessage(null);
    setTested(null);
  };
  const input = (): LLMProviderInput => ({
    ...form,
    manual_models: manualText.split("\n").map((m) => m.trim()).filter(Boolean),
  });
  const offer = (found: string[], extra: string[]) => setModels(Array.from(new Set([...found, ...extra])));

  async function test() {
    setBusy("test");
    setMessage(null);
    setTested(null);
    try {
      const result = await api.testLLMProvider(kind, input());
      setTested(result);
      if (result.models?.length) offer(result.models, input().manual_models);
    } catch (err) {
      setMessage({ tone: "danger", text: err instanceof Error ? err.message : "No se pudo probar." });
    } finally {
      setBusy(null);
    }
  }

  // "Actualizar modelos" on the server uses the saved connection: with an unsaved key or address, ask with what is typed
  const connectionEdited =
    !!form.api_key || !!form.clear_api_key || form.vendor !== provider.vendor || form.base_url !== provider.base_url || provider.origin !== "app";

  async function refreshModels() {
    setBusy("models");
    setMessage(null);
    try {
      if (connectionEdited) {
        const result = await api.testLLMProvider(kind, input());
        setTested(result);
        if (result.models?.length) {
          offer(result.models, input().manual_models);
          toast(`${result.models.length} modelos disponibles. Guarda para usar esta conexión.`);
        }
        return;
      }
      const result = await api.refreshLLMModels(kind);
      offer(result.models, input().manual_models);
      toast(`${result.models.length} modelos disponibles en ${provider.label}.`);
      useLLMStore.getState().load();
    } catch (err) {
      setMessage({ tone: "danger", text: err instanceof Error ? err.message : "No se pudieron obtener los modelos." });
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setMessage(null);
    try {
      const saved = await api.saveLLMProvider(kind, input(), provider.origin === "app" ? provider.revision : undefined);
      onSaved(saved);
      setForm(toProviderInput(saved));
      setManualText(saved.manual_models.join("\n"));
      setModels(saved.models);
      setMessage({ tone: "success", text: "Guardado. Los próximos informes usarán esta configuración." });
      setTested(null);
      if (saved.enabled) {
        // the previous result was about the previous key or address
        checkHealth(kind, saved.default_model, true);
        if (saved.discovery_enabled) {
          await api
            .refreshLLMModels(kind)
            .then((r) => offer(r.models, saved.manual_models))
            .catch(() => {}); // the health check above already says why
        }
      }
      useLLMStore.getState().load();
    } catch (err) {
      setMessage({ tone: "danger", text: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  }

  const vendorField = vendors.length > 1 && (
    <Field label={kind === "cloud" ? "Proveedor" : "Programa del servidor"}>
      {(p) => (
        <select {...p} value={form.vendor} onChange={(e) => set("vendor", e.target.value)} className="field-input" disabled={!!busy}>
          {vendors.map((v) => (
            <option key={v.vendor} value={v.vendor}>
              {v.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  const urlField = (
    <Field
      label={kind === "cloud" ? "API endpoint" : "URL del servidor"}
      optional={kind === "cloud"}
      hint={vendor?.default_base_url ? `Vacío = ${vendor.default_base_url}` : "Incluye el puerto, p. ej. http://llm-server:8000"}
    >
      {(p) => (
        <input {...p} value={form.base_url} onChange={(e) => set("base_url", e.target.value)} className="field-input font-mono"
          placeholder={vendor?.default_base_url || "http://llm-server:8000"} spellCheck={false} disabled={!!busy} />
      )}
    </Field>
  );
  const keyField = (
    <Field
      label="API key"
      optional={!vendor?.requires_api_key}
      hint={
        provider.api_key_set
          ? `Guardada${provider.api_key_hint ? ` (termina en ${provider.api_key_hint})` : ""}. Déjala vacía para conservarla.`
          : vendor?.requires_api_key
            ? "Obligatoria para este proveedor."
            : "Solo si tu servidor la exige."
      }
    >
      {(p) => (
        <span className="flex items-center gap-2">
          <span className="relative block flex-1">
            <input
              {...p}
              type={showKey ? "text" : "password"}
              value={form.api_key ?? ""}
              onChange={(e) => {
                set("api_key", e.target.value);
                set("clear_api_key", false);
              }}
              placeholder={provider.api_key_set ? `••••••••${provider.api_key_hint ?? ""}` : ""}
              autoComplete="new-password"
              className="field-input pr-10"
              disabled={!!busy || !encryptionReady}
            />
            <button type="button" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? "Ocultar API key" : "Mostrar API key"}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-fg-subtle hover:text-fg">
              {showKey ? <IconEyeOff className="h-4 w-4" /> : <IconEye className="h-4 w-4" />}
            </button>
          </span>
          {provider.api_key_set && (
            <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted">
              <input type="checkbox" checked={!!form.clear_api_key} onChange={(e) => set("clear_api_key", e.target.checked)} />
              Quitar
            </label>
          )}
        </span>
      )}
    </Field>
  );

  return (
    <div className="space-y-5 pb-6">
      <div className="grid gap-4 sm:grid-cols-2">
        {vendorField}
        {kind !== "cloud" && urlField}
        {keyInSight && keyField}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Modelo predeterminado" className="min-w-[14rem] flex-1">
            {(p) =>
              customModel ? (
                <input {...p} value={form.default_model} onChange={(e) => set("default_model", e.target.value)}
                  className="field-input font-mono" placeholder="nombre-exacto-del-modelo" spellCheck={false} />
              ) : (
                <select {...p} value={form.default_model} onChange={(e) => set("default_model", e.target.value)} className="field-input font-mono">
                  {!models.includes(form.default_model) && <option value={form.default_model}>{form.default_model || "Elige un modelo"}</option>}
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              )
            }
          </Field>
          <Button variant="secondary" onClick={refreshModels} loading={busy === "models"} disabled={!!busy}
            icon={<IconRefresh className="h-4 w-4" />}>
            Actualizar modelos
          </Button>
        </div>
        <button type="button" onClick={() => setCustomModel((v) => !v)} className="rounded text-[13px] font-medium text-primary hover:underline">
          {customModel ? "Elegir de la lista" : "Escribir otro modelo"}
        </button>
        <p className="text-[13px] text-fg-subtle">
          {provider.discovered_models.length
            ? `${provider.discovered_models.length} modelos descubiertos en el proveedor.`
            : models.length > 1
              ? `${models.length} modelos disponibles.`
              : "La lista aparece cuando el proveedor acepta la conexión."}
        </p>
      </div>

      <Disclosure title="Más opciones" summary={`${kind === "cloud" ? "Endpoint" : "API key"}, modelos adicionales y parámetros del modelo`}>
        <div className="space-y-6">
          {kind === "cloud" && urlField}
          {!keyInSight && keyField}
          <Field label="Modelos adicionales" optional hint="Uno por línea. Para proveedores que no permiten descubrirlos.">
            {(p) => (
              <textarea {...p} rows={2} value={manualText} onChange={(e) => setManualText(e.target.value)} className="field-input font-mono text-[13px]" spellCheck={false} />
            )}
          </Field>
          <Switch checked={form.discovery_enabled} onChange={(v) => set("discovery_enabled", v)} label="Descubrir modelos automáticamente"
            description="Consultar al proveedor qué modelos sirve." />
          <ParamsEditor params={form.params} onChange={(params) => set("params", params)} disabled={!!busy} />
          <Switch checked={form.enabled} onChange={(v) => set("enabled", v)} label="Habilitada"
            description="Si la apagas, nadie puede elegirla y sale del orden de uso." />
        </div>
      </Disclosure>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {tested && !tested.ok && <Alert tone="danger" title={tested.label}>{tested.detail}</Alert>}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 text-[13px] text-fg-subtle" aria-live="polite">
          {tested?.ok ? (
            <StatusDot tone="ok">
              Responde{tested.latency_ms != null ? ` en ${(tested.latency_ms / 1000).toFixed(1).replace(".", ",")} s` : ""}.
              {form.api_key || connectionEdited ? " Guarda para usarla." : ""}
            </StatusDot>
          ) : provider.origin === "app" ? (
            `Última modificación: ${formatDateTime(provider.updated_at)}`
          ) : (
            "Valores iniciales del servidor (backend/.env)."
          )}
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          {onRemove && (
            <Button variant="link" onClick={onRemove} disabled={!!busy}>
              Dejar de usar
            </Button>
          )}
          <Button variant="secondary" onClick={test} loading={busy === "test"} disabled={!!busy}>
            Probar
          </Button>
          <Button onClick={save} loading={busy === "save"} disabled={!!busy}>
            {!provider.enabled && form.enabled ? "Guardar y habilitar" : "Guardar"}
          </Button>
        </div>
      </div>
    </div>
  );
}
