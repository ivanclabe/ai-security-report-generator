import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { periodName, reportPeriod } from "../lib/period";
import { reportFilename } from "../lib/reportFiles";
import { downloadReport } from "../services/api";
import { useConversationStore } from "../store/useConversationStore";
import { toast } from "../store/useToastStore";

interface DownloadableReport {
  report_id: string;
  title?: string | null;
  company?: string | null;
  version: number;
  format?: string;
}

/** Download a report, the same way from every screen. */
export function useReportDownload() {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  async function download(report: DownloadableReport) {
    setDownloadingId(report.report_id);
    try {
      // "ACME Corp Noviembre 2026": the report's own title does not say whose it is
      const period = reportPeriod(report.title);
      const name = [report.company, period ? periodName(period) : report.title].filter(Boolean).join(" ");
      await downloadReport(report.report_id, reportFilename(name, report.version, report.format));
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo descargar.", "error");
    } finally {
      setDownloadingId(null);
    }
  }

  return { download, downloadingId };
}

/** Open a report's conversation in the assistant. */
export function useOpenReport() {
  const navigate = useNavigate();
  const selectConversation = useConversationStore((s) => s.selectConversation);

  return async (conversationId: string) => {
    navigate("/asistente");
    try {
      await selectConversation(conversationId);
    } catch (err) {
      toast(err instanceof Error ? err.message : "No se pudo abrir el informe.", "error");
    }
  };
}
