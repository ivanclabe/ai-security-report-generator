import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useOpenReport, useReportDownload } from "../hooks/useReportActions";
import { formatLabel, periodName, reportPeriod } from "../lib/period";
import * as api from "../services/api";
import { usePreviewStore, type PreviewTarget } from "../store/usePreviewStore";
import { IconDownload, IconMinus, IconPlus, IconX } from "./icons";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { Spinner } from "./ui/Spinner";

// the PDF reader is heavy: it is downloaded the first time someone opens a preview
const PdfPages = lazy(() => import("./PdfPages"));

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];

function describe(target: PreviewTarget) {
  if (target.kind === "template") {
    return { title: target.template.name, detail: "Muestra de la plantilla con datos ficticios" };
  }
  const { report, company } = target;
  const period = reportPeriod(report.title);
  const name = period ? periodName(period) : null;
  return {
    title: company || (name ? `Informe de ${name.toLowerCase()}` : report.title || "Informe de seguridad"),
    detail: [company ? name : null, `Versión ${report.version}`, formatLabel(report.format)].filter(Boolean).join(" · "),
  };
}

/** The document over the whole app, to review it before downloading it. */
function Preview({ target }: { target: PreviewTarget }) {
  const close = usePreviewStore((s) => s.close);
  const { download, downloadingId } = useReportDownload();
  const openReport = useOpenReport();
  const [data, setData] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pages, setPages] = useState<{ current: number; total: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const panelRef = useRef<HTMLDivElement>(null);
  const { title, detail } = describe(target);

  useEffect(() => {
    const controller = new AbortController();
    const load =
      target.kind === "report"
        ? api.getReportPreview(target.report.report_id, controller.signal)
        : api.getTemplatePreview(target.template.key, controller.signal);
    load.then(
      (blob) => !controller.signal.aborted && setData(blob),
      (err) => !controller.signal.aborted && setError(err instanceof Error ? err.message : "No se pudo cargar la vista previa."),
    );
    return () => controller.abort();
  }, [target, attempt]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key !== "Tab") return;
      // keep the focus inside while the document covers the app
      const stops = [...panelRef.current!.querySelectorAll<HTMLElement>("button:not(:disabled), [tabindex='0']")];
      const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement === edge || document.activeElement === panelRef.current) {
        e.preventDefault();
        (e.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [close]);

  const onPage = useCallback((current: number, total: number) => setPages({ current, total }), []);
  const step = (direction: 1 | -1) => setZoom((z) => ZOOMS[ZOOMS.indexOf(z) + direction] ?? z);
  const iconButton =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-2 hover:text-fg disabled:opacity-40 sm:h-10 sm:w-10";

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`Vista previa: ${title}`}
      className="fixed inset-0 z-50 flex flex-col bg-canvas text-fg outline-none"
    >
      <header className="flex min-h-16 items-center gap-2 border-b border-line bg-surface py-2 pl-4 pr-2 sm:gap-4 sm:pl-6 sm:pr-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">{title}</h2>
          <p className="truncate text-[13px] text-fg-muted">{detail}</p>
        </div>
        {pages && (
          <div className="hidden items-center md:flex">
            <p className="mr-3 text-[13px] tabular-nums text-fg-muted">
              Página {pages.current} de {pages.total}
            </p>
            <button type="button" className={iconButton} onClick={() => step(-1)} disabled={zoom === ZOOMS[0]} aria-label="Alejar">
              <IconMinus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="w-11 text-center text-[13px] tabular-nums text-fg-muted" aria-live="polite">
              {Math.round(zoom * 100)} %
            </span>
            <button type="button" className={iconButton} onClick={() => step(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} aria-label="Acercar">
              <IconPlus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {target.kind === "report" && (
          <>
            {target.conversationId && (
              <Button
                variant="secondary"
                className="hidden lg:inline-flex"
                onClick={() => {
                  close();
                  openReport(target.conversationId!);
                }}
              >
                Ajustar en el asistente
              </Button>
            )}
            <Button
              className="max-sm:h-11"
              onClick={() => download({ ...target.report, company: target.company })}
              loading={downloadingId === target.report.report_id}
              icon={<IconDownload className="h-4 w-4" aria-hidden="true" />}
            >
              Descargar
            </Button>
          </>
        )}
        <button type="button" onClick={close} aria-label="Cerrar la vista previa" className={iconButton}>
          <IconX className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      <div className="relative min-h-0 flex-1">
        {error ? (
          <div className="mx-auto max-w-xl p-6">
            <Alert
              tone="danger"
              title="No se pudo mostrar la vista previa"
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setError(null);
                    setData(null);
                    setAttempt((n) => n + 1);
                  }}
                >
                  Reintentar
                </Button>
              }
            >
              {error}
            </Alert>
          </div>
        ) : (
          <>
            {!pages && (
              <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-fg-muted">
                <Spinner className="h-4 w-4 text-primary" /> Preparando la vista previa…
              </p>
            )}
            {data && (
              <Suspense fallback={null}>
                <PdfPages data={data} zoom={zoom} onPage={onPage} onError={setError} />
              </Suspense>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function DocumentPreview() {
  const target = usePreviewStore((s) => s.target);
  if (!target) return null;
  const key = target.kind === "report" ? `${target.report.report_id}-${target.report.version}` : target.template.key;
  return createPortal(<Preview key={key} target={target} />, document.body);
}
