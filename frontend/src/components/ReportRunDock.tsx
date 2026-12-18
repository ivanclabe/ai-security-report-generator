import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOpenReport, useReportDownload } from "../hooks/useReportActions";
import { PROVIDER_LABELS } from "../store/useLLMStore";
import { usePreviewStore } from "../store/usePreviewStore";
import { RUN_STEPS, useReportRunStore } from "../store/useReportRunStore";
import { IconAlertCircle, IconCheckCircle, IconChevronDown, IconCircle, IconDownload, IconX } from "./icons";
import { SourceNotConfiguredNotice } from "./SourceNotConfiguredNotice";
import { Button } from "./ui/Button";
import { Spinner } from "./ui/Spinner";

function Steps({ current }: { current: number }) {
  return (
    <ol className="space-y-2">
      {RUN_STEPS.map((label, i) => {
        const state = i < current ? "done" : i === current ? "active" : "pending";
        return (
          <li
            key={label}
            aria-current={state === "active" ? "step" : undefined}
            className={`flex items-center gap-3 text-[13px] ${
              state === "active" ? "font-semibold text-fg" : state === "done" ? "text-fg" : "text-fg-subtle"
            }`}
          >
            {state === "done" ? (
              <IconCheckCircle className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            ) : state === "active" ? (
              <Spinner className="h-4 w-4 shrink-0 text-primary" />
            ) : (
              <IconCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {label}
            {state === "done" && <span className="sr-only">(listo)</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** Follows the report being generated across the whole app, and hands it over when it is ready. */
export function ReportRunDock() {
  const { phase, request, step, llm, report, conversationId, message, errorCode, retry, dismiss } = useReportRunStore();
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const { download, downloadingId } = useReportDownload();
  const open = useOpenReport();
  const preview = usePreviewStore((s) => s.open);
  if (phase === "idle" || !request) return null;

  const running = phase === "running";
  const title = running
    ? `Generando informe de ${request.company}`
    : phase === "done"
      ? `Informe de ${request.company} listo`
      : `No se pudo generar el informe de ${request.company}`;
  const fallback = llm?.last_fallback;

  return (
    <section
      aria-label="Informe en curso"
      className="pointer-events-auto rounded-xl border border-line bg-surface p-4 text-fg shadow-pop"
    >
      <div className="flex items-start gap-2">
        {phase === "done" && <IconCheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />}
        {phase === "error" && <IconAlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />}
        <p className="min-w-0 flex-1 text-sm font-semibold leading-6" role="status">
          {title}
          {running && collapsed && <span className="font-normal text-fg-muted"> · {RUN_STEPS[step]}</span>}
        </p>
        {running ? (
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Mostrar los pasos" : "Ocultar los pasos"}
            className="-m-1 rounded-md p-2 text-fg-muted hover:bg-surface-2"
          >
            <IconChevronDown className={`h-4 w-4 transition-transform ${collapsed ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={dismiss}
            aria-label="Cerrar aviso"
            className="-m-1 rounded-md p-2 text-fg-muted hover:bg-surface-2"
          >
            <IconX className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {running && !collapsed && (
        <div className="mt-3 space-y-3">
          <Steps current={step} />
          {fallback && (
            <p className="text-[13px] text-warning-fg">
              Cambio de IA: {PROVIDER_LABELS[fallback.from] ?? fallback.from} → {PROVIDER_LABELS[fallback.to] ?? fallback.to} (
              {fallback.reason_label.toLowerCase()})
            </p>
          )}
          <p className="text-[13px] text-fg-muted">Puedes seguir usando la app. Mantén esta pestaña abierta.</p>
        </div>
      )}

      {phase === "done" && report && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => preview({ kind: "report", report, company: request.company, conversationId })}>
            Vista previa
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => download({ ...report, company: request.company })}
            loading={downloadingId === report.report_id}
            icon={<IconDownload className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Descargar
          </Button>
          {conversationId && (
            <Button size="sm" variant="secondary" onClick={() => open(conversationId)}>
              Ajustar en el asistente
            </Button>
          )}
        </div>
      )}

      {phase === "error" && (
        <div className="mt-2 space-y-3">
          {errorCode === "source_not_configured" ? (
            <SourceNotConfiguredNotice compact />
          ) : (
            <>
              <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-[13px] text-fg-muted">
                {message?.replace(/^No se pudo generar el informe:\s*/, "").replace(/^- /gm, "")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={retry}>
                  Reintentar
                </Button>
                <Button size="sm" variant="secondary" onClick={() => navigate("/informes/nuevo")}>
                  Cambiar los datos
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
