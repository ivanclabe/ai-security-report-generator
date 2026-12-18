import { useEffect, useMemo, useState } from "react";
import { IconDownload, IconFileText, IconSearch } from "../components/icons";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { LinkButton } from "../components/ui/LinkButton";
import { Page, PageHeader } from "../components/ui/PageHeader";
import { LoadingBlock } from "../components/ui/Spinner";
import { useOpenReport, useReportDownload } from "../hooks/useReportActions";
import { formatDateTime } from "../lib/format";
import { formatLabel, isFullMonth, monthLabel, reportPeriod, shortRange } from "../lib/period";
import * as api from "../services/api";
import { usePreviewStore } from "../store/usePreviewStore";
import { useReportRunStore } from "../store/useReportRunStore";
import type { RecentReport } from "../types";

const LIMIT = 50; // the most the API returns
const OTHER = "otros";

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

interface Row extends RecentReport {
  name: string;
  monthKey: string; // "2026-11", or OTHER
  monthName: string;
  /** Dates, when the report does not cover a whole month. */
  range: string | null;
}

function toRow(report: RecentReport): Row {
  const period = reportPeriod(report.title);
  return {
    ...report,
    name: report.company || report.title || "Informe de seguridad",
    monthKey: period ? period.end.slice(0, 7) : OTHER,
    monthName: period ? monthLabel(period.end) : "Otros períodos",
    range: period && !isFullMonth(period) ? shortRange(period) : null,
  };
}

export function ReportsPage() {
  const [reports, setReports] = useState<RecentReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState("");
  const [company, setCompany] = useState("");
  const [month, setMonth] = useState("");
  const finishedRun = useReportRunStore((s) => s.phase === "done");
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
    return () => {
      cancelled = true;
    };
  }, [finishedRun, reload]);

  const rows = useMemo(() => (reports ?? []).map(toRow), [reports]);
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
              <caption className="sr-only">Informes generados, la última versión de cada uno</caption>
              <thead className="border-b border-line text-xs text-fg-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-normal">
                    Empresa
                  </th>
                  <th scope="col" className="hidden py-2 pr-4 font-normal md:table-cell">
                    Versión
                  </th>
                  <th scope="col" className="hidden py-2 pr-4 font-normal md:table-cell">
                    Formato
                  </th>
                  <th scope="col" className="hidden py-2 pr-4 font-normal md:table-cell">
                    Generado
                  </th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              {months.map(([key, label]) => {
                const group = visible.filter((r) => r.monthKey === key);
                if (!group.length) return null;
                return (
                  <tbody key={key}>
                    <tr className="border-b border-line">
                      <th scope="rowgroup" colSpan={5} className="pb-3 pt-7 text-sm font-semibold text-fg">
                        {label}
                      </th>
                    </tr>
                    {group.map((r) => (
                      <tr key={r.report_id} className="border-b border-line">
                        <td className="py-2.5 pr-4">
                          <p className="font-semibold text-fg">{r.name}</p>
                          {r.range && <p className="text-[13px] text-fg-muted">{r.range}</p>}
                          <p className="text-[13px] text-fg-muted md:hidden">
                            v{r.version} · {formatLabel(r.format)} · {formatDateTime(r.created_at)}
                          </p>
                        </td>
                        <td className="hidden py-2.5 pr-4 tabular-nums text-fg-muted md:table-cell">v{r.version}</td>
                        <td className="hidden py-2.5 pr-4 text-fg-muted md:table-cell">{formatLabel(r.format)}</td>
                        <td className="hidden whitespace-nowrap py-2.5 pr-4 tabular-nums text-fg-muted md:table-cell">
                          {formatDateTime(r.created_at)}
                        </td>
                        <td className="py-2">
                          <div className="-mr-3 flex justify-end">
                            <Button
                              size="sm"
                              variant="link"
                              onClick={() => preview({ kind: "report", report: r, company: r.company, conversationId: r.conversation_id })}
                              aria-label={`Vista previa de ${r.name}, ${r.monthName}`}
                            >
                              Ver
                            </Button>
                            <Button
                              size="sm"
                              variant="link"
                              className="max-sm:hidden"
                              onClick={() => open(r.conversation_id)}
                              aria-label={`Ajustar ${r.name}, ${r.monthName}, en el asistente`}
                            >
                              Ajustar
                            </Button>
                            <Button
                              size="sm"
                              variant="link"
                              loading={downloadingId === r.report_id}
                              onClick={() => download(r)}
                              icon={<IconDownload className="h-4 w-4" aria-hidden="true" />}
                              aria-label={`Descargar ${r.name}, ${r.monthName}`}
                            >
                              <span className="hidden sm:inline">Descargar</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                );
              })}
            </table>
          )}
          {rows.length === LIMIT && (
            <p className="mt-6 text-[13px] text-fg-subtle">Se muestran los {LIMIT} informes más recientes.</p>
          )}
        </>
      )}
    </Page>
  );
}
