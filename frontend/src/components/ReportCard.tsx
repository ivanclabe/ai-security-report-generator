import { useReportDownload } from "../hooks/useReportActions";
import { formatLabel, periodName, reportPeriod } from "../lib/period";
import { usePreviewStore } from "../store/usePreviewStore";
import type { ReportInfo } from "../types";
import { IconDownload, IconFileText } from "./icons";
import { Button } from "./ui/Button";

/** The report a message produced. */
export function ReportCard({ report, company }: { report: ReportInfo; company?: string | null }) {
  const preview = usePreviewStore((s) => s.open);
  const { download, downloadingId } = useReportDownload();
  const period = reportPeriod(report.title);
  const extension = report.format === "pdf" ? "pdf" : "docx";
  return (
    <div className="mt-3 flex max-w-lg flex-wrap items-center gap-3 rounded-xl border border-line-strong px-4 py-3">
      <IconFileText className="h-5 w-5 shrink-0 text-fg-muted" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-semibold text-fg" title={report.title ?? undefined}>
          {period ? `Informe de ${periodName(period).toLowerCase()}` : report.title || "Informe de seguridad"}
        </p>
        <p className="mt-0.5 text-[13px] text-fg-muted">
          <span>v{report.version}</span> · {report.section_count} secciones · {formatLabel(report.format)}
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={() => preview({ kind: "report", report, company })}>
        Vista previa
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => download({ ...report, company })}
        loading={downloadingId === report.report_id}
        icon={<IconDownload className="h-4 w-4" aria-hidden="true" />}
        aria-label={`Descargar (.${extension})`}
      >
        Descargar
      </Button>
    </div>
  );
}
