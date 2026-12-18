import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { IconAlertCircle, IconArrowRight, IconEye, IconEyeOff } from "../components/icons";
import { SourceConnectionPanel, type ConnectionSteps, type PanelTone } from "../components/SourceConnectionPanel";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Disclosure } from "../components/ui/Disclosure";
import { Field, Switch } from "../components/ui/Field";
import { LoadingBlock } from "../components/ui/Spinner";
import { useSourceReachability } from "../hooks/useSourceReachability";
import { AdminPage } from "../layout/SectionPage";
import { formatDateTime, formatRelative } from "../lib/format";
import * as api from "../services/api";
import { useAuthStore } from "../store/useAuthStore";
import { useSourceStatusStore } from "../store/useSourceStatusStore";
import { toast } from "../store/useToastStore";
import type { SourceConnectionTest, SourceSettings, SourceSettingsInput, SourceStep } from "../types";

type SaveError = { message: string; offerSkipTest?: boolean };

function toInput(s: SourceSettings): SourceSettingsInput {
  return {
    scheme: s.scheme,
    host: s.host,
    base_path: s.base_path,
    alarms_path: s.alarms_path,
    notifications_path: s.notifications_path,
    username: s.username,
    password: "",
    verify_tls: s.verify_tls,
    timeout_seconds: s.timeout_seconds,
    alarms_limit: s.alarms_limit,
    reconcile_indicators: s.reconcile_indicators,
  };
}

function previewUrl(input: SourceSettingsInput, path: string): string {
  if (/^https?:\/\//i.test(path.trim())) return path.trim();
  if (!input.host.trim()) return "—";
  const base = input.base_path.trim() ? `/${input.base_path.trim().replace(/^\/+|\/+$/g, "")}` : "";
  return `${input.scheme}://${input.host.trim()}${base}/${path.trim().replace(/^\/+/, "")}`;
}

type Contact = { ok: boolean; message: string; failedStep: SourceStep | null; when: string | null };

/** The last time the backend talked to this server (last 24 h), from the observability events. */
function useLastContact(host: string | undefined): Contact | null {
  const [contact, setContact] = useState<(Contact & { host: string }) | null>(null);
  useEffect(() => {
    if (!host) return;
    let cancelled = false;
    api
      .getObservabilitySummary()
      .then(({ source: { last_event: event } }) => {
        if (cancelled || !event) return;
        // a contact with a previous address says nothing about this one
        if (event.context?.host && event.context.host !== host) return;
        setContact({
          host,
          ok: event.status === "ok",
          message: event.message,
          failedStep: (event.context?.failed_step as SourceStep | undefined) ?? null,
          when: event.occurred_at,
        });
      })
      .catch(() => {}); // only informative
    return () => {
      cancelled = true;
    };
  }, [host]);
  return contact?.host === host ? contact : null;
}

function StatusOnly() {
  const status = useSourceStatusStore((s) => s.status);
  return (
    <AdminPage narrow>
      {!status ? (
        <LoadingBlock />
      ) : (
        <SourceConnectionPanel
          tone={status.configured ? "ok" : "warning"}
          title={status.configured ? `Configurada: ${status.host}` : "Sin configurar"}
          detail={status.configured ? undefined : `Falta ${status.missing.join(", ")}.`}
        />
      )}
      <p className="mt-4 text-sm text-fg-muted">
        Solo un administrador puede cambiar la dirección o las credenciales de la fuente. Si algo no funciona, avísale
        indicando el mensaje de error que viste.
      </p>
    </AdminPage>
  );
}

/** What to show and say, from the network check (now) and the last login attempt (maybe hours ago). */
function describeConnection({
  host,
  testing,
  reachable,
  last,
  justTested,
}: {
  host: string;
  testing: boolean;
  reachable: boolean | null;
  last: Contact | null;
  justTested: boolean;
}): { tone: PanelTone; title: string; detail?: string; steps: ConnectionSteps } {
  const network = reachable === null ? "checking" : reachable ? "ok" : "failed";
  if (testing) {
    return {
      tone: "neutral",
      title: `Probando la conexión con ${host}…`,
      steps: { network: reachable ? "ok" : "checking", login: reachable ? "checking" : "pending", data: "pending" },
    };
  }
  if (reachable === false) {
    return {
      tone: "danger",
      title: `No hay red hacia ${host}`,
      detail:
        "Conecta la VPN del cliente; esta página lo detecta sola cuando vuelva. El problema no es el usuario ni la contraseña: sin red no se llegan a enviar.",
      steps: { network, login: "pending", data: "pending" },
    };
  }
  const when = justTested ? "" : ` Fue ${formatRelative(last?.when ?? null)}: prueba la conexión para ver el estado actual.`;
  if (last?.ok) {
    return {
      tone: "ok",
      title: `Conectada a ${host}`,
      detail: justTested ? last.message : `Último contacto correcto: ${formatRelative(last.when)}`,
      steps: { network, login: "ok", data: "ok" },
    };
  }
  if (last && last.failedStep !== "network") {
    return {
      tone: "danger",
      title: last.failedStep === "login" ? `${host} no permitió iniciar sesión` : `El último intento con ${host} falló`,
      detail: last.message + when,
      steps: {
        network,
        login: last.failedStep === "login" ? "failed" : last.failedStep === "data" ? "ok" : "pending",
        data: last.failedStep === "data" ? "failed" : "pending",
      },
    };
  }
  return {
    tone: "neutral",
    title: reachable ? `Hay red con ${host}; falta probar el acceso` : `Comprobando la red hacia ${host}…`,
    detail: reachable ? "Prueba la conexión para confirmar el usuario y la contraseña." : undefined,
    steps: { network, login: "pending", data: "pending" },
  };
}

export function SourceSettingsPage() {
  const isAdmin = useAuthStore((s) => s.me?.is_admin);
  return isAdmin ? <SourceSettingsEditor /> : <StatusOnly />;
}

function SourceSettingsEditor() {
  const location = useLocation();
  const returnTo = (location.state as { from?: string } | null)?.from;
  const reloadStatus = useSourceStatusStore((s) => s.load);

  const [settings, setSettings] = useState<SourceSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<SourceSettingsInput | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [saveError, setSaveError] = useState<SaveError | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [savedNow, setSavedNow] = useState(false);
  const [tested, setTested] = useState<Contact | null>(null);
  const lastContact = useLastContact(settings?.host);
  const { reachable, report: reportReachable } = useSourceReachability(settings?.host);

  async function fetchSettings() {
    try {
      const s = await api.getSourceSettings();
      setSettings(s);
      setForm(toInput(s));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "No se pudo cargar la configuración.");
    }
  }

  function load() {
    setLoadError(null);
    fetchSettings();
  }

  useEffect(() => {
    let cancelled = false;
    api
      .getSourceSettings()
      .then((s) => {
        if (cancelled) return;
        setSettings(s);
        setForm(toInput(s));
      })
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "No se pudo cargar la configuración."));
    return () => {
      cancelled = true;
    };
  }, []);

  const changed = useMemo(() => {
    if (!settings || !form) return false;
    const base = toInput(settings);
    return (Object.keys(base) as (keyof SourceSettingsInput)[]).some((k) => k !== "password" && base[k] !== form[k]) || !!form.password;
  }, [settings, form]);

  if (loadError) {
    return (
      <AdminPage narrow>
        <Alert tone="danger" action={<Button size="sm" variant="secondary" onClick={load}>Reintentar</Button>}>
          {loadError}
        </Alert>
      </AdminPage>
    );
  }
  if (!settings || !form) {
    return (
      <AdminPage>
        <LoadingBlock label="Cargando configuración…" />
      </AdminPage>
    );
  }

  const set = <K extends keyof SourceSettingsInput>(key: K, value: SourceSettingsInput[K]) => {
    setForm((f) => (f ? { ...f, [key]: value } : f));
    if (key === "host") setTested(null); // that test was about another server
    setSaveError(null);
    setTestError(null);
    setSavedNow(false);
  };
  const passwordRequired = !settings.password_set;
  const canSubmit = !!form.host.trim() && !!form.username.trim() && (!passwordRequired || !!form.password);
  const insecure = form.scheme === "http";

  function recordTest(result: SourceConnectionTest) {
    setTested({ ok: result.ok, message: result.message, failedStep: result.failed_step, when: new Date().toISOString() });
    // the network check watches the saved server; a test of another address says nothing about it
    if (form?.host === settings?.host) reportReachable(result.failed_step !== "network");
  }

  async function test() {
    if (!form) return;
    setBusy("test");
    setSaveError(null);
    setTestError(null);
    try {
      recordTest(await api.testSourceSettings(form));
    } catch (err) {
      setTestError(err instanceof Error ? err.message : "No se pudo probar la conexión.");
    } finally {
      setBusy(null);
    }
  }

  async function save(skipTest = false) {
    if (!form || !settings) return;
    setBusy("save");
    setSaveError(null);
    setTestError(null);
    try {
      const result = await api.saveSourceSettings(form, { skipTest, revision: settings.origin === "app" ? settings.revision : undefined });
      if (result.test) recordTest(result.test);
      if (!result.saved) {
        setSaveError({
          message:
            result.test?.failed_step === "network"
              ? `No se guardó: no hay red hacia ${form.host} y no se pudo comprobar. Conecta la VPN y guarda de nuevo, o guarda ahora y prueba después.`
              : `No se guardó: ${result.test?.message ?? "la prueba de conexión falló."}`,
          offerSkipTest: true,
        });
        return;
      }
      if (!result.test) setTested(null);
      setSettings(result.settings);
      setForm(toInput(result.settings));
      setSavedNow(true);
      toast(skipTest ? "Guardado sin probar. Prueba la conexión cuando haya red." : "Guardado. Los próximos informes usarán esta configuración.");
      reloadStatus();
    } catch (err) {
      setSaveError({ message: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  }

  const missing = !settings.host || !settings.username || !settings.password_set;
  // testing (or having tested) an address that is not the saved one: only that test speaks for it
  const otherHost = form.host.trim() !== settings.host;
  const connection = describeConnection({
    host: form.host.trim() || settings.host,
    testing: !!busy,
    reachable: otherHost ? (tested ? tested.failedStep !== "network" : null) : reachable,
    last: tested ?? (otherHost || savedNow ? null : lastContact),
    justTested: !!tested,
  });
  const panel: { tone: PanelTone; title: string; detail?: string; steps?: ConnectionSteps } =
    missing && !tested && !busy
      ? { tone: "warning", title: "Sin configurar", detail: "Completa la dirección, el usuario y la contraseña para poder generar informes." }
      : otherHost && !tested && !busy
        ? { tone: "neutral", title: `${form.host.trim() || "Servidor nuevo"} está sin probar`, detail: "Prueba la conexión o guarda: al guardar también se comprueba." }
        : connection;

  const address = previewUrl(form, "");

  return (
    <AdminPage>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit && changed && !busy) save();
        }}
      >
        <div className="space-y-4">
          <SourceConnectionPanel
            {...panel}
            action={
              <Button variant="secondary" onClick={test} loading={busy === "test"} disabled={!!busy || !canSubmit}>
                {changed ? "Probar con los cambios" : "Probar conexión"}
              </Button>
            }
          />
          {testError && <Alert tone="warning">{testError}</Alert>}
          {!settings.provider_active && (
            <Alert tone="info">
              La app usa datos de demostración (DATA_PROVIDER=mock). Esta configuración se aplicará al activar la fuente real.
            </Alert>
          )}
          {!settings.encryption_ready && (
            <Alert tone="danger" title="No se puede guardar la contraseña">
              Falta SOURCE_SECRET_KEY en el servidor: la contraseña se guarda cifrada y sin esa clave no es posible.
            </Alert>
          )}
          {returnTo && savedNow && (
            <Alert
              tone="success"
              action={
                <Link to={returnTo} className="inline-flex items-center gap-1 font-semibold underline">
                  Volver <IconArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              }
            >
              Listo. Ya puedes volver a donde estabas.
            </Alert>
          )}
        </div>

        <section aria-labelledby="fuente-servidor" className="mt-8">
          <h2 id="fuente-servidor" className="text-base font-semibold text-fg">
            Servidor
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-[7.5rem_minmax(0,1.8fr)_minmax(0,1fr)]">
            <Field label="Protocolo">
              {(p) => (
                <select {...p} value={form.scheme} onChange={(e) => set("scheme", e.target.value as "http" | "https")} className="field-input" disabled={!!busy}>
                  <option value="https">https</option>
                  <option value="http">http</option>
                </select>
              )}
            </Field>
            <Field label="IP o host">
              {(p) => (
                <input
                  {...p}
                  value={form.host}
                  onChange={(e) => set("host", e.target.value)}
                  className="field-input"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="10.2.85.8 o soc.empresa.com:8443"
                  disabled={!!busy}
                />
              )}
            </Field>
            <Field label="Ruta base" optional>
              {(p) => (
                <input
                  {...p}
                  value={form.base_path}
                  onChange={(e) => set("base_path", e.target.value)}
                  className="field-input"
                  spellCheck={false}
                  autoComplete="off"
                  disabled={!!busy}
                />
              )}
            </Field>
          </div>
          <p className="mt-2 text-[13px] text-fg-muted">
            Dirección final: <span className="break-all font-mono text-fg">{address.replace(/\/$/, "")}</span>
          </p>
          {insecure && (
            <p className="mt-2 flex items-start gap-2 text-[13px] text-warning-fg">
              <IconAlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              Conexión sin cifrar (http): úsala solo a través de la VPN y solicita https al proveedor.
            </p>
          )}
        </section>

        <section aria-labelledby="fuente-acceso" className="mb-8 mt-8">
          <h2 id="fuente-acceso" className="text-base font-semibold text-fg">
            Acceso
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Usuario">
              {(p) => (
                <input
                  {...p}
                  value={form.username}
                  onChange={(e) => set("username", e.target.value)}
                  className="field-input"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={!!busy}
                />
              )}
            </Field>
            <Field
              label="Contraseña"
              hint={settings.password_set ? "Déjalo vacío para conservar la guardada. Se guarda cifrada." : "Obligatoria la primera vez. Se guarda cifrada."}
            >
              {(p) => (
                <span className="relative block">
                  <input
                    {...p}
                    type={showPassword ? "text" : "password"}
                    value={form.password ?? ""}
                    onChange={(e) => set("password", e.target.value)}
                    autoComplete="new-password"
                    placeholder={settings.password_set ? "•••••••• (guardada)" : ""}
                    className="field-input pr-11"
                    disabled={!!busy || !settings.encryption_ready}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-fg-subtle hover:text-fg"
                  >
                    {showPassword ? <IconEyeOff className="h-4 w-4" /> : <IconEye className="h-4 w-4" />}
                  </button>
                </span>
              )}
            </Field>
          </div>
        </section>

        <Disclosure title="Opciones avanzadas" summary="Rutas de alertas y notificaciones · Certificado TLS · Tiempo de espera · Límite de filas">
          <div className="space-y-6">
            <Field label="URL de Alertas" hint={<span className="break-all font-mono">{previewUrl(form, form.alarms_path)}</span>}>
              {(p) => (
                <input
                  {...p}
                  value={form.alarms_path}
                  onChange={(e) => set("alarms_path", e.target.value)}
                  className="field-input"
                  spellCheck={false}
                  disabled={!!busy}
                />
              )}
            </Field>
            <Field label="URL de Notificaciones" hint={<span className="break-all font-mono">{previewUrl(form, form.notifications_path)}</span>}>
              {(p) => (
                <input
                  {...p}
                  value={form.notifications_path}
                  onChange={(e) => set("notifications_path", e.target.value)}
                  className="field-input"
                  spellCheck={false}
                  disabled={!!busy}
                />
              )}
            </Field>
            <p className="text-[13px] text-fg-subtle">Son rutas dentro del servidor, o una URL completa si alguna vive en otro.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tiempo de espera (s)" hint="Entre 1 y 300.">
                {(p) => (
                  <input
                    {...p}
                    type="number"
                    min={1}
                    max={300}
                    value={form.timeout_seconds}
                    onChange={(e) => set("timeout_seconds", Number(e.target.value))}
                    className="field-input"
                    disabled={!!busy}
                  />
                )}
              </Field>
              <Field label="Límite de filas por consulta" hint="Valor de limite= en el export.">
                {(p) => (
                  <input
                    {...p}
                    type="number"
                    min={1}
                    max={100000}
                    value={form.alarms_limit}
                    onChange={(e) => set("alarms_limit", Number(e.target.value))}
                    className="field-input"
                    disabled={!!busy}
                  />
                )}
              </Field>
            </div>
            <Switch
              checked={form.verify_tls}
              onChange={(v) => set("verify_tls", v)}
              label="Verificar el certificado TLS"
              description="Solo aplica con https. Mantenlo activo; desactivarlo permite suplantar el servidor."
              disabled={!!busy}
            />
            <Switch
              checked={form.reconcile_indicators}
              onChange={(v) => set("reconcile_indicators", v)}
              label="Conciliar Alertas con Notificaciones"
              description="Compara el total de alertas con el panel y avisa si no coinciden."
              disabled={!!busy}
            />
          </div>
        </Disclosure>

        <p className="mt-4 text-[13px] text-fg-subtle">
          {settings.origin === "app"
            ? `Última modificación: ${formatDateTime(settings.updated_at)} · revisión ${settings.revision}`
            : "Valores iniciales del servidor (backend/.env). Al guardar pasan a gestionarse desde aquí."}
        </p>

        {changed && (
          <div className="sticky bottom-0 -mx-4 -mb-6 mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-4 sm:-mx-6 sm:px-6 lg:-mx-10 lg:-mb-10 lg:px-10">
            {saveError ? (
              <p role="alert" className="flex min-w-0 max-w-[68ch] flex-1 basis-72 items-start gap-2 text-sm text-danger-fg">
                <IconAlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">{saveError.message}</span>
              </p>
            ) : (
              <p className="text-sm text-fg">Tienes cambios sin guardar</p>
            )}
            <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
              <Button
                variant="link"
                onClick={() => {
                  setForm(toInput(settings));
                  setSaveError(null);
                  setTestError(null);
                  setTested(null);
                }}
                disabled={!!busy}
              >
                Descartar
              </Button>
              {saveError?.offerSkipTest && (
                <Button variant="secondary" onClick={() => save(true)} disabled={!!busy}>
                  Guardar sin probar
                </Button>
              )}
              <Button type="submit" loading={busy === "save"} disabled={!!busy || !canSubmit}>
                {busy === "save" ? "Probando y guardando…" : "Guardar cambios"}
              </Button>
            </div>
          </div>
        )}
      </form>
    </AdminPage>
  );
}
