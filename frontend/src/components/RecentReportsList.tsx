import { useOpenReport, useReportDownload } from "../hooks/useReportActions";
import { formatDateTime } from "../lib/format";
import { formatLabel, periodName, reportPeriod } from "../lib/period";
import { usePreviewStore } from "../store/usePreviewStore";
import type { RecentReport } from "../types";
import { IconDownload } from "./icons";
import { Button } from "./ui/Button";

/** The company is what tells one report from another: it goes first. */
export function RecentReportsList({ reports }: { reports: RecentReport[] }) {
  const { download, downloadingId } = useReportDownload();
  const open = useOpenReport();
  const preview = usePreviewStore((s) => s.open);
  return (
    <ul className="divide-y divide-line">
      {reports.map((r) => {
        const name = r.company || r.title || "Informe de seguridad";
        const period = reportPeriod(r.title);
        return (
          <li key={r.report_id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-4">
            <div className="min-w-0 flex-1 basis-56">
              <p className="truncate text-sm font-semibold text-fg">{name}</p>
              <p className="mt-0.5 text-[13px] text-fg-muted">
                {period ? `${periodName(period)} · ` : ""}v{r.version} · {formatLabel(r.format)}
              </p>
            </div>
            <p className="w-40 text-[13px] tabular-nums text-fg-muted">{formatDateTime(r.created_at)}</p>
            <div className="-mx-3 flex">
              <Button
                size="sm"
                variant="link"
                onClick={() => preview({ kind: "report", report: r, company: r.company, conversationId: r.conversation_id })}
                aria-label={`Vista previa de ${name}`}
              >
                Ver
              </Button>
              <Button size="sm" variant="link" onClick={() => open(r.conversation_id)} aria-label={`Ajustar ${name} en el asistente`}>
                Ajustar
              </Button>
              <Button
                size="sm"
                variant="link"
                loading={downloadingId === r.report_id}
                onClick={() => download(r)}
                icon={<IconDownload className="h-4 w-4" aria-hidden="true" />}
                aria-label={`Descargar ${name}`}
              >
                Descargar
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
