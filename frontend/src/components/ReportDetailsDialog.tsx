import { useEffect, useState, type ReactNode } from "react";
import { AUDIENCES, RISK_LEVELS } from "../lib/constants";
import { formatCost, formatDateTime, formatDuration, formatRate } from "../lib/format";
import { formatLabel, longRange, reportPeriod } from "../lib/period";
import * as api from "../services/api";
import { BUILT_IN_LABEL } from "../store/useTemplatesStore";
import type { ExchangeRate, RecentReport, ReportDetails, ReportVersionDetails } from "../types";
import { Alert } from "./ui/Alert";
import { Field } from "./ui/Field";
import { Modal } from "./ui/Modal";
import { LoadingBlock } from "./ui/Spinner";

const number = new Intl.NumberFormat("es-CO");

type Item = [label: string, value: ReactNode];

/** Rows without a value are left out: it was not recorded, and nothing is assumed. */
function Section({ title, items }: { title: string; items: Item[] }) {
  const known = items.filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== false);
  if (!known.length) return null;
  return (
    <section>
      <h3 className="text-[13px] font-semibold text-fg">{title}</h3>
      <dl className="mt-2 grid gap-x-4 grid-cols-[7.5rem_1fr] gap-y-1.5 text-sm sm:grid-cols-[9.5rem_1fr]">
        {known.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-fg-muted">{label}</dt>
            <dd className="min-w-0 break-words text-fg">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function templateName(template: ReportVersionDetails["template"]): string {
  if (!template) return BUILT_IN_LABEL;
  return `${template.name ?? "Plantilla de Word"}${template.deleted ? " (ya eliminada)" : ""}`;
}

function VersionDetails({ version, rate }: { version: ReportVersionDetails; rate: ExchangeRate | null }) {
  const { run } = version;
  const llm = run?.llm;
  const request = run?.request;
  const period =
    request?.start_date && request.end_date ? { start: request.start_date, end: request.end_date } : reportPeriod(version.title);
  const isForm = run?.mode === "deterministic";
  // an empty value means "everything" / the general level only when the request itself was recorded
  const isRecorded = !!request?.start_date;
  const filter = (values: string[] | null | undefined, all: string) => values?.join(", ") || (isRecorded ? all : null);

  return (
    <div className="space-y-6">
      {llm ? (
        <Section
          title="Inteligencia artificial"
          items={[
            ["Proveedor", llm.vendor && llm.vendor !== llm.provider ? `${llm.provider} · ${llm.vendor}` : llm.provider],
            ["Modelo", llm.model],
            ["Selección", llm.requested_provider && (llm.requested_provider === "Auto" ? "Automática, por el orden de uso" : `Fija en ${llm.requested_provider}`)],
            ["Respaldo", llm.fallback_used ? `Sí, el primero no respondió${llm.fallback_reason ? `: ${llm.fallback_reason.toLowerCase()}` : ""}` : null],
            ["Tokens", llm.input_tokens || llm.output_tokens ? `${number.format(llm.input_tokens ?? 0)} de entrada, ${number.format(llm.output_tokens ?? 0)} de salida` : null],
            ["Tiempo de la IA", llm.latency_ms ? formatDuration(llm.latency_ms) : null],
            ["Costo estimado", run.estimated_cost_usd ? `${formatCost(run.estimated_cost_usd, rate)}${rate ? ` (${formatRate(rate)})` : ""}` : null],
          ]}
        />
      ) : (
        <Alert>No quedó registrado con qué IA ni con qué filtros se generó esta versión.</Alert>
      )}
      <Section
        title="Documento"
        items={[
          ["Plantilla", templateName(version.template)],
          ["Formato", formatLabel(version.format)],
        ]}
      />
      <Section
        title="Datos solicitados"
        items={[
          ["Período", period && longRange(period)],
          ["Nivel de detalle", isRecorded && (AUDIENCES.find((a) => a.value === (request.audience ?? ""))?.label ?? request.audience)],
          ["Categorías", filter(request?.focus_categories, "Todas")],
          ["Niveles de riesgo", filter(request?.risk_level_filter?.map((level) => RISK_LEVELS.find((r) => r.value === level)?.label ?? level), "Todos")],
          ["Indicaciones", request?.report_requirements],
          ["Petición", run && !isForm ? version.change_summary : null],
        ]}
      />
      <Section
        title="Generación"
        items={[
          ["Desde", run && (isForm ? "Formulario" : "Asistente")],
          ["Por", run?.generated_by],
          ["Fecha", formatDateTime(version.created_at)],
          ["Duración", run?.duration_ms ? formatDuration(run.duration_ms) : null],
          ["Versión de la app", run?.system_version],
        ]}
      />
    </div>
  );
}

/** With what a report was generated: AI, template, data requested. One version at a time. */
export function ReportDetailsDialog({ report, onClose }: { report: RecentReport; onClose: () => void }) {
  const [details, setDetails] = useState<ReportDetails | null>(null);
  const [selected, setSelected] = useState(report.version);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.getReportDetails(report.report_id).then(
      (result) => !cancelled && setDetails(result),
      (err) => !cancelled && setError(err instanceof Error ? err.message : "No se pudieron cargar los detalles."),
    );
    return () => {
      cancelled = true;
    };
  }, [report.report_id]);

  const versions = details?.versions;
  const version = versions?.find((v) => v.version === selected) ?? versions?.[0];
  return (
    <Modal title="Detalles del informe" description={report.company || report.title} onClose={onClose}>
      {error ? (
        <Alert tone="danger">{error}</Alert>
      ) : !version ? (
        <LoadingBlock label="Cargando detalles…" />
      ) : (
        <>
          {versions!.length > 1 && (
            <Field label="Versión" className="mb-6">
              {(props) => (
                <select {...props} value={version.version} onChange={(e) => setSelected(Number(e.target.value))} className="field-input">
                  {versions!.map((v) => (
                    <option key={v.version} value={v.version}>
                      v{v.version} · {formatDateTime(v.created_at)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <VersionDetails version={version} rate={details!.exchange_rate} />
        </>
      )}
    </Modal>
  );
}
