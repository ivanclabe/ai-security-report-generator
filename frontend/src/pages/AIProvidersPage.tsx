import { useEffect, useRef, useState, type ReactNode } from "react";
import { AIOutage } from "../components/llm/AIOutage";
import { ProviderEditor } from "../components/llm/ProviderEditor";
import { IconAlertCircle, IconChevronDown } from "../components/icons";
import { Alert } from "../components/ui/Alert";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Disclosure } from "../components/ui/Disclosure";
import { Field, Switch } from "../components/ui/Field";
import { LoadingBlock } from "../components/ui/Spinner";
import { StatusDot } from "../components/ui/StatusDot";
import { AdminPage } from "../layout/SectionPage";
import { currentAnswer, hasFixedProvider, healthOf, isUsable, usageOrder } from "../lib/aiProviders";
import * as api from "../services/api";
import { PROVIDER_LABELS, useLLMStore } from "../store/useLLMStore";
import { toast } from "../store/useToastStore";
import type { LLMProviderKind, LLMProviderSettings, LLMProvidersAdmin, LLMRouting } from "../types";

const KINDS: LLMProviderKind[] = ["cloud", "local", "vllm"];

const DESCRIPTIONS: Record<LLMProviderKind, string> = {
  cloud: "Modelos en la nube: Anthropic, OpenAI o Google. Necesita una API key.",
  vllm: "Un servidor vLLM propio, con modelos abiertos.",
  local: "Ollama u otro servidor compatible, en tu equipo o en tu red.",
};

type Rules = Pick<LLMRouting, "preflight_check" | "runtime_fallback" | "health_ttl_seconds"> & { order: LLMProviderKind[] };

const rulesOf = ({ routing, providers }: LLMProvidersAdmin): Rules => ({
  order: usageOrder(routing, providers),
  preflight_check: routing.preflight_check,
  runtime_fallback: routing.runtime_fallback,
  health_ttl_seconds: routing.health_ttl_seconds,
});

export function AIProvidersPage() {
  const [data, setData] = useState<LLMProvidersAdmin | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getLLMProviders()
      .then((d) => !cancelled && setData(d))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "No se pudo cargar la configuración."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AdminPage>
      {error && <Alert tone="danger">{error}</Alert>}
      {!data && !error && <LoadingBlock label="Cargando proveedores…" />}
      {data && <UsageOrder data={data} onChange={setData} />}
    </AdminPage>
  );
}

/** The list is the rule: the first AI that answers is the one used. */
function UsageOrder({ data, onChange }: { data: LLMProvidersAdmin; onChange: (d: LLMProvidersAdmin) => void }) {
  const { providers, routing } = data;
  const health = useLLMStore((s) => s.health);
  const checkHealth = useLLMStore((s) => s.checkHealth);
  const selection = useLLMStore((s) => s.selection);
  const select = useLLMStore((s) => s.select);
  const [draft, setDraft] = useState<Rules | null>(null);
  const [open, setOpen] = useState<LLMProviderKind | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const moved = useRef<{ kind: LLMProviderKind; delta: number } | null>(null);

  const saved = rulesOf(data);
  const rules = draft ?? saved;
  // a provider disabled while the order was being edited leaves it
  const order = rules.order.filter((kind) => providers.some((p) => p.provider === kind && isUsable(p)));
  const unused = KINDS.filter((kind) => !order.includes(kind));
  const changed = draft !== null && JSON.stringify({ ...draft, order }) !== JSON.stringify(saved);
  const fixed = hasFixedProvider(routing);
  const { answering, blocked: blockedNow } = currentAnswer(routing, providers, health);
  // while it is being checked again, the last answer stays: the notice must not come and go
  const [blocked, setBlocked] = useState(false);
  if (blockedNow !== null && blockedNow !== blocked) setBlocked(blockedNow);
  const byKind = (kind: LLMProviderKind) => providers.find((p) => p.provider === kind);

  useEffect(() => {
    for (const p of providers) if (isUsable(p) && healthOf(p, health) === undefined) checkHealth(p.provider, p.default_model);
  }, [providers, health, checkHealth]);

  useEffect(() => {
    // the moved row keeps the focus; at either end its button is disabled, so the opposite one takes it
    if (!moved.current) return;
    const { kind, delta } = moved.current;
    moved.current = null;
    const button = (dir: number) => document.getElementById(`mover-${kind}-${dir}`) as HTMLButtonElement | null;
    (button(delta)?.disabled ? button(-delta) : button(delta))?.focus();
  }, [order]);

  const edit = (change: Partial<Rules>) => {
    setDraft({ ...rules, order, ...change });
    setSaveError(null);
  };

  function move(kind: LLMProviderKind, delta: number) {
    const next = order.filter((k) => k !== kind);
    const position = order.indexOf(kind) + delta;
    next.splice(position, 0, kind);
    moved.current = { kind, delta };
    edit({ order: next });
    setAnnouncement(`${PROVIDER_LABELS[kind]} pasa al puesto ${position + 1} de ${order.length}.`);
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      const result = await api.saveLLMRouting(
        { ...rules, default_provider: "auto", auto_order: order.length ? order : routing.auto_order },
        routing.origin === "app" ? routing.revision : undefined,
      );
      onChange({ ...data, routing: result });
      setDraft(null);
      toast("Orden de uso guardado.");
      useLLMStore.getState().load();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  }

  const onSaved = (provider: LLMProviderSettings) =>
    onChange({ ...data, providers: providers.map((p) => (p.provider === provider.provider ? provider : p)) });

  function reveal(kind: LLMProviderKind) {
    setOpen(kind);
    requestAnimationFrame(() => document.getElementById(`ia-${kind}`)?.scrollIntoView?.({ block: "center" }));
  }

  function row(kind: LLMProviderKind, index?: number) {
    const provider = byKind(kind);
    if (!provider) return null;
    return (
      <ProviderRow
        key={kind}
        provider={provider}
        position={index === undefined ? undefined : { index, total: order.length, onMove: (delta) => move(kind, delta) }}
        answering={answering === kind}
        noBackup={index !== undefined && answering !== null && answering !== kind && order.length === 2}
        open={open === kind}
        onToggle={() => setOpen(open === kind ? null : kind)}
        onUse={index === undefined && isUsable(provider) ? () => edit({ order: [...order, kind] }) : undefined}
      >
        <ProviderEditor
          provider={provider}
          vendors={data.vendors[kind]}
          encryptionReady={data.encryption_ready}
          onSaved={onSaved}
          onRemove={
            index !== undefined && order.length > 1
              ? () => {
                  setOpen(null);
                  edit({ order: order.filter((k) => k !== kind) });
                }
              : undefined
          }
        />
      </ProviderRow>
    );
  }

  return (
    <>
      {!data.encryption_ready && (
        <Alert tone="danger" title="No se pueden guardar API keys" className="mb-6">
          Falta SOURCE_SECRET_KEY en el servidor: las claves se guardan cifradas y sin esa clave no es posible.
        </Alert>
      )}
      {blocked && (
        <AIOutage
          providers={providers}
          order={fixed ? saved.order.slice(0, 1) : saved.order}
          encryptionReady={data.encryption_ready}
          onSaved={onSaved}
          onEdit={reveal}
        />
      )}

      <section aria-labelledby="ia-orden">
        <h2 id="ia-orden" className="text-xl font-semibold text-fg">
          Orden de uso
        </h2>
        <p className="mt-1 max-w-[68ch] text-sm text-fg-muted">Los informes y el asistente usan la primera IA disponible.</p>
        {selection.provider !== "auto" && !fixed && (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-fg">
            Tú elegiste usar siempre {PROVIDER_LABELS[selection.provider]}: este orden no se aplica a tus informes.
            <button
              type="button"
              onClick={() => select({ provider: "auto", model: null })}
              className="rounded font-medium text-primary-subtle-fg underline-offset-4 hover:underline"
            >
              Seguir el orden
            </button>
          </p>
        )}
        {order.length > 0 && (
          <ol className="mt-5 border-b border-line">{order.map((kind, i) => row(kind, i))}</ol>
        )}
        {order.length === 1 && !blocked && (
          <div className="mt-3">
            <StatusDot tone="warning">
              No hay respaldo: si {PROVIDER_LABELS[order[0]]} falla, los informes se detienen.
            </StatusDot>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </section>

      {unused.length > 0 && (
        <section aria-labelledby="ia-sin-usar" className="mt-10">
          <h2 id="ia-sin-usar" className="text-base font-semibold text-fg">
            Sin usar
          </h2>
          <ul className="mt-3 border-b border-line">{unused.map((kind) => row(kind))}</ul>
        </section>
      )}

      <section aria-labelledby="ia-reglas" className="mt-10 max-w-3xl space-y-5">
        <h2 id="ia-reglas" className="text-base font-semibold text-fg">
          Si algo falla
        </h2>
        <Switch
          checked={rules.runtime_fallback}
          onChange={(v) => edit({ runtime_fallback: v })}
          label="Si una falla a mitad de un informe, pasar a la siguiente"
          description="Por tiempo de espera, conexión o error del servidor."
        />
        <Switch
          checked={rules.preflight_check}
          onChange={(v) => edit({ preflight_check: v })}
          label="Comprobar la IA antes de cada informe"
          description="Si la primera no responde, se empieza con la siguiente."
        />
        <Disclosure title="Más opciones" summary={`La comprobación se repite cada ${rules.health_ttl_seconds} segundos`}>
          <Field label="Repetir la comprobación cada (segundos)" hint="0 = comprobar siempre.">
            {(p) => (
              <input
                {...p}
                type="number"
                min={0}
                max={3600}
                value={rules.health_ttl_seconds}
                onChange={(e) => edit({ health_ttl_seconds: Number(e.target.value) })}
                className="field-input sm:max-w-[10rem]"
              />
            )}
          </Field>
        </Disclosure>
      </section>

      <p className="mt-6 text-[13px] text-fg-subtle">
        Las API keys se guardan cifradas y no se vuelven a mostrar. Las llamadas a los proveedores salen siempre del servidor.
      </p>

      {(changed || (fixed && order.length > 1)) && (
        <div className="sticky bottom-0 z-10 -mx-4 -mb-6 mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-4 sm:-mx-6 sm:px-6 lg:-mx-10 lg:-mb-10 lg:px-10">
          {saveError ? (
            <p role="alert" className="flex min-w-0 max-w-[68ch] flex-1 basis-72 items-start gap-2 text-sm text-danger-fg">
              <IconAlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{saveError}</span>
            </p>
          ) : (
            <p className="min-w-0 max-w-[68ch] flex-1 basis-72 text-sm text-fg">
              {changed
                ? "Tienes cambios sin guardar"
                : `Hoy solo se usa ${PROVIDER_LABELS[routing.default_provider]}: si falla, los informes se detienen. Guarda este orden para que pasen a la siguiente.`}
            </p>
          )}
          <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
            {changed && (
              <Button
                variant="link"
                onClick={() => {
                  setDraft(null);
                  setSaveError(null);
                }}
                disabled={saving}
              >
                Descartar
              </Button>
            )}
            <Button onClick={save} loading={saving}>
              Guardar orden
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function ProviderRow({
  provider,
  position,
  answering,
  noBackup,
  open,
  onToggle,
  onUse,
  children,
}: {
  provider: LLMProviderSettings;
  position?: { index: number; total: number; onMove: (delta: number) => void };
  answering: boolean;
  /** The other one is answering and this one, its only backup, is not there. */
  noBackup: boolean;
  open: boolean;
  onToggle: () => void;
  onUse?: () => void;
  children: ReactNode;
}) {
  const result = useLLMStore((s) => healthOf(provider, s.health));
  const checkHealth = useLLMStore((s) => s.checkHealth);
  const kind = provider.provider;
  const usable = isUsable(provider);
  const failed = usable && !!result && result !== "checking" && !result.ok;
  const retrying = result === "checking";

  const status: { tone: "ok" | "danger" | "neutral"; label: string } = !usable
    ? { tone: "neutral", label: isUsable({ ...provider, enabled: true }) ? "Deshabilitada" : "Sin configurar" }
    : !result || result === "checking"
      ? { tone: "neutral", label: "Comprobando…" }
      : { tone: result.ok ? "ok" : "danger", label: result.label };

  return (
    <li id={`ia-${kind}`} aria-label={provider.label} className="border-t border-line">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-5 md:flex-nowrap">
        {position && (
          <span aria-hidden="true" className={`w-6 shrink-0 self-start text-xl font-semibold leading-6 tabular-nums md:self-center ${position.index === 0 ? "text-fg" : "text-fg-subtle"}`}>
            {position.index + 1}
          </span>
        )}
        <div className="min-w-0 flex-1 basis-40">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-base font-semibold text-fg">{provider.label}</h3>
            {answering && <Badge tone="primary">Responde ahora</Badge>}
          </div>
          <p className="mt-0.5 break-words text-sm text-fg-muted">
            {usable ? `${provider.vendor_label} · ${provider.default_model}` : DESCRIPTIONS[kind]}
          </p>
        </div>
        {position && position.total > 1 && (
          <div className="flex shrink-0 self-start md:order-last md:self-center">
            {([-1, 1] as const).map((delta) => (
              <button
                key={delta}
                id={`mover-${kind}-${delta}`}
                type="button"
                onClick={() => position.onMove(delta)}
                disabled={delta < 0 ? position.index === 0 : position.index === position.total - 1}
                aria-label={`${delta < 0 ? "Subir" : "Bajar"} ${provider.label}`}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-2 hover:text-fg disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <IconChevronDown className={`h-4 w-4 ${delta < 0 ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        <div className={`w-full md:w-44 md:pl-0 ${position ? "pl-10" : ""}`}>
          <StatusDot tone={status.tone}>{status.label}</StatusDot>
        </div>
        <div className={`flex w-full flex-wrap gap-2 md:justify-end md:pl-0 ${position ? "pl-10" : ""} ${position && position.total > 1 ? "md:w-72" : "md:w-96"}`}>
          {(failed || retrying) && !open && (
            <Button
              variant="secondary"
              onClick={() => checkHealth(kind, provider.default_model, true)}
              loading={retrying}
              aria-label={`Comprobar ${provider.label} de nuevo`}
            >
              {retrying ? "Comprobando" : "Reintentar"}
            </Button>
          )}
          {onUse && !open && (
            <Button variant="secondary" onClick={onUse} aria-label={`Usar ${provider.label}`}>
              Usar
            </Button>
          )}
          <Button
            variant={usable ? "link" : "secondary"}
            onClick={onToggle}
            className={usable ? "first:-ml-4 md:first:ml-0" : ""}
            aria-expanded={open}
            aria-controls={`ia-${kind}-ajustes`}
            aria-label={`${open ? "Cerrar" : usable ? "Editar" : "Configurar"} ${provider.label}`}
          >
            {open ? "Cerrar" : usable ? "Editar" : "Configurar"}
          </Button>
        </div>
      </div>
      {failed && result.detail && (
        <p className={`-mt-2 max-w-[75ch] pb-5 text-sm text-fg ${position ? "pl-10" : ""}`}>
          {result.detail}
          {noBackup && " Mientras tanto no hay respaldo."}
        </p>
      )}
      <div id={`ia-${kind}-ajustes`} hidden={!open} className={position ? "md:pl-10" : ""}>
        {children}
      </div>
    </li>
  );
}
