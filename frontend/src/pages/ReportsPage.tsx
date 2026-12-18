import { Fragment, useEffect, useMemo, useState } from "react";
import { IconDownload, IconFileText, IconSearch } from "../components/icons";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { ReportDetailsDialog } from "../components/ReportDetailsDialog";
import { EmptyState } from "../components/ui/EmptyState";
import { LinkButton } from "../components/ui/LinkButton";
import { Page, PageHeader } from "../components/ui/PageHeader";
import { LoadingBlock } from "../components/ui/Spinner";
import { useOpenReport, useReportDownload } from "../hooks/useReportActions";
import { formatDateTime } from "../lib/format";
import { formatLabel, monthLabel, periodName, reportPeriod } from "../lib/period";
import * as api from "../services/api";
import { useLLMStore } from "../store/useLLMStore";
import { usePreviewStore } from "../store/usePreviewStore";
import { useReportRunStore } from "../store/useReportRunStore";
import type { FailedRun, GenerateReportRequest, RecentReport } from "../types";

const LIMIT = 50; // the most the API returns
const OTHER = "otros";

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

interface Row {
  id: string;
  name: string;
  createdAt: string;
  monthKey: string; // "2026-11", or OTHER
  monthName: string;
  periodText: string;
  /** Exactly one of the two: a report, or a request that ended without one. */
  report?: RecentReport;
  failed?: FailedRun;
}

function toRow(entry: { report: RecentReport } | { failed: FailedRun }): Row {
  const isReport = "report" in entry;
  const { start_date: start, end_date: end } = isReport ? {} : entry.failed.request;
  const period = isReport ? reportPeriod(entry.report.title) : start && end ? { start, end } : null;
  return {
    ...entry,
    id: isReport ? entry.report.report_id : entry.failed.run_id,
    name: (isReport ? entry.report.company || entry.report.title : entry.failed.request.company) || "Informe de seguridad",
    createdAt: isReport ? entry.report.created_at : entry.failed.created_at,
    monthKey: period ? period.end.slice(0, 7) : OTHER,
    monthName: period ? monthLabel(period.end) : "Otros períodos",
    periodText: period ? periodName(period) : "—",
  };
}

/** The same request again, with the AI chosen now: the one that failed may have been the problem. */
function retryRequest({ request }: FailedRun): GenerateReportRequest {
  return {
    company: request.company!,
    start_date: request.start_date!,
    end_date: request.end_date!,
    template: request.template ?? undefined,
    audience: request.audience ?? undefined,
    focus_categories: request.focus_categories ?? undefined,
    risk_level_filter: request.risk_level_filter ?? undefined,
    format: request.format ?? undefined,
    llm: useLLMStore.getState().selection,
  };
}

export function ReportsPage() {
  const [reports, setReports] = useState<RecentReport[] | null>(null);
  const [failed, setFailed] = useState<FailedRun[]>([]);
  const [details, setDetails] = useState<RecentReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");
  const [company, setCompany] = useState("");
  const [month, setMonth] = useState("");
  const runPhase = useReportRunStore((s) => s.phase);
  const startRun = useReportRunStore((s) => s.start);
  const { download, downloadingId } = useReportDownload();
  const open = useOpenReport();
  const preview = usePreviewStore((s) => s.open);

  useEffect(() => {
    let cancelled = false;
    api
      .listRecentReports(LIMIT)
      .then((list) => {
        if (cancelled) return;
        setReports(list);
        setError(null);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "No se pudieron cargar los informes."));
    // a complement: the reports are shown even if this cannot be read
    api.listFailedRuns().then((list) => !cancelled && setFailed(list), () => {});
    return () => {
      cancelled = true;
    };
  }, [runPhase, reload]);

  const rows = useMemo(
    // most recently generated first
    () =>
      [...(reports ?? []).map((report) => toRow({ report })), ...failed.map((run) => toRow({ failed: run }))].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      ),
    [reports, failed],
  );
  const companies = useMemo(() => [...new Set(rows.map((r) => r.name))].sort((a, b) => a.localeCompare(b, "es")), [rows]);
  const months = useMemo(
    // newest first; "Otros períodos" always last
    () =>
      [...new Map(rows.map((r) => [r.monthKey, r.monthName]))].sort(([a], [b]) =>
        a === OTHER ? 1 : b === OTHER ? -1 : b.localeCompare(a),
      ),
    [rows],
  );
  const visible = rows.filter(
    (r) =>
      (!company || r.name === company) &&
      (!month || r.monthKey === month) &&
      normalize(`${r.name} ${r.monthName}`).includes(normalize(search.trim())),
  );
  const isFiltered = !!(company || month || search.trim());

  return (
    <Page>
      <PageHeader title="Informes" />

      {error && (
        <Alert
          tone="danger"
          className="mb-6"
          action={
            <Button size="sm" variant="secondary" onClick={() => setReload((n) => n + 1)}>
              Reintentar
            </Button>
          }
        >
          {error}
        </Alert>
      )}

      {reports === null ? (
        !error && <LoadingBlock label="Cargando informes…" />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<IconFileText className="h-5 w-5" />}
          title="Aún no hay informes"
          description="El primero que generes aparecerá aquí, listo para descargar."
          action={<LinkButton to="/informes/nuevo">Generar informe</LinkButton>}
        />
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] lg:max-w-[52rem]">
            <label className="relative block">
              <span className="sr-only">Buscar empresa</span>
              <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar empresa"
                className="field-input pl-10"
              />
            </label>
            <select value={company} onChange={(e) => setCompany(e.target.value)} aria-label="Empresa" className="field-input sm:w-52">
              <option value="">Todas las empresas</option>
              {companies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Mes" className="field-input sm:w-48">
              <option value="">Todos los meses</option>
              {months.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          {visible.length === 0 ? (
            <EmptyState
              icon={<IconSearch className="h-5 w-5" />}
              title="Ningún informe coincide"
              description="Prueba con otra empresa o con otro mes."
              action={
                isFiltered && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearch("");
                      setCompany("");
                      setMonth("");
                    }}
                  >
                    Quitar filtros
                  </Button>
                )
              }
            />
          ) : (
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Informes, del generado más recientemente al más antiguo</caption>
              <thead className="border-b border-line text-xs text-fg-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-normal">
                    Empresa
                  </th>
                  <th scope="col" className="hidden py-2 pr-4 font-normal md:table-cell">
                    Período
                  </th>
                  <th scope="col" className="hidden py-2 pr-4 font-normal md:table-cell">
                    Documento
                  </th>
                  <th scope="col" aria-sort="descending" className="hidden py-2 pr-4 font-normal md:table-cell">
                    Generado
                  </th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const { report: r, failed: run, name, periodText } = row;
                  const document = r ? `v${r.version} · ${formatLabel(r.format)}` : "No se generó";
                  return (
                    <Fragment key={row.id}>
                      <tr className={run?.error ? "" : "border-b border-line"}>
                        <td className="py-2.5 pr-4">
                          <p className="font-semibold text-fg">{name}</p>
                          <p className="text-[13px] text-fg-muted md:hidden">
                            {periodText} · <span className={run && "text-danger"}>{document}</span>
                            <br />
                            {formatDateTime(row.createdAt)}
                          </p>
                        </td>
                        <td className="hidden whitespace-nowrap py-2.5 pr-4 text-fg-muted md:table-cell">{periodText}</td>
                        <td className={`hidden whitespace-nowrap py-2.5 pr-4 tabular-nums md:table-cell ${run ? "text-danger" : "text-fg-muted"}`}>
                          {document}
                        </td>
                        <td className="hidden whitespace-nowrap py-2.5 pr-4 tabular-nums text-fg-muted md:table-cell">
                          {formatDateTime(row.createdAt)}
                        </td>
                        <td className="py-2">
                          <div className="-mr-3 flex justify-end">
                            {run && run.request.company && (
                              <Button
                                size="sm"
                                variant="link"
                                disabled={runPhase === "running"}
                                onClick={() => startRun(retryRequest(run))}
                                aria-label={`Reintentar ${name}, ${periodText}`}
                              >
                                Reintentar
                              </Button>
                            )}
                            {r && (
                              <>
                                <Button
                                  size="sm"
                                  variant="link"
                                  onClick={() => preview({ kind: "report", report: r, company: r.company, conversationId: r.conversation_id })}
                                  aria-label={`Vista previa de ${name}, ${periodText}`}
                                >
                                  Ver
                                </Button>
                                <Button
                                  size="sm"
                                  variant="link"
                                  onClick={() => setDetails(r)}
                                  aria-label={`Detalles de ${name}, ${periodText}`}
                                >
                                  Detalles
                                </Button>
                                <Button
                                  size="sm"
                                  variant="link"
                                  className="max-sm:hidden"
                                  onClick={() => open(r.conversation_id)}
                                  aria-label={`Ajustar ${name}, ${periodText}, en el asistente`}
                                >
                                  Ajustar
                                </Button>
                                <Button
                                  size="sm"
                                  variant="link"
                                  loading={downloadingId === r.report_id}
                                  onClick={() => download(r)}
                                  icon={<IconDownload className="h-4 w-4" aria-hidden="true" />}
                                  aria-label={`Descargar ${name}, ${periodText}`}
                                >
                                  <span className="hidden lg:inline">Descargar</span>
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      {run?.error && (
                        <tr className="border-b border-line">
                          <td colSpan={5} className="pb-3 text-[13px] text-fg-muted">
                            <span className="block max-w-3xl">{run.error}</span>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
          {reports.length === LIMIT && (
            <p className="mt-6 text-[13px] text-fg-subtle">Se muestran los {LIMIT} informes más recientes.</p>
          )}
        </>
      )}
      {details && <ReportDetailsDialog report={details} onClose={() => setDetails(null)} />}
    </Page>
  );
}
