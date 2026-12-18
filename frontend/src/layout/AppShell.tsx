import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { DocumentPreview } from "../components/DocumentPreview";
import { IconMenu, IconX } from "../components/icons";
import { ReportRunDock } from "../components/ReportRunDock";
import { Toaster } from "../components/ui/Toaster";
import { useLLMStore } from "../store/useLLMStore";
import { usePreviewStore } from "../store/usePreviewStore";
import { useReportRunStore } from "../store/useReportRunStore";
import { useSourceStatusStore } from "../store/useSourceStatusStore";
import { pageTitle } from "./navigation";
import { Sidebar } from "./Sidebar";

// Pages with their own bar at the bottom: notices float above it.
const BOTTOM_BAR_PAGES = ["/asistente", "/informes/nuevo", "/fuente-de-datos"];

export function AppShell() {
  const [isNavOpen, setIsNavOpen] = useState(false);
  const { pathname } = useLocation();
  const title = pageTitle(pathname);
  const loadStatus = useSourceStatusStore((s) => s.load);
  const loadLLM = useLLMStore((s) => s.load);
  const isGenerating = useReportRunStore((s) => s.phase === "running");
  const isPreviewing = usePreviewStore((s) => s.target !== null); // only the notices go above it

  useEffect(() => {
    loadStatus();
    loadLLM(); // the user's default AI: every screen that starts a report or a chat turn uses it
  }, [loadStatus, loadLLM]);

  useEffect(() => {
    document.title = title === "Informes de Seguridad" ? title : `${title} · Informes de Seguridad`;
  }, [title]);

  // Signing out leaves the shell: the next user must not see this one's report.
  useEffect(
    () => () => {
      useReportRunStore.getState().dismiss();
      usePreviewStore.getState().close();
    },
    [],
  );

  // The report travels on this tab's connection: closing it would cancel the report.
  useEffect(() => {
    if (!isGenerating) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isGenerating]);

  useEffect(() => {
    if (!isNavOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setIsNavOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isNavOpen]);

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-surface">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-pop"
      >
        Saltar al contenido
      </a>

      {isNavOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setIsNavOpen(false)} aria-hidden="true" />
      )}
      <div
        className={`fixed inset-y-0 left-0 z-40 transition-transform lg:visible lg:static lg:translate-x-0 ${
          isNavOpen ? "visible translate-x-0 shadow-pop" : "invisible -translate-x-full"
        }`}
      >
        <Sidebar onNavigate={() => setIsNavOpen(false)} />
        {isNavOpen && (
          <button
            onClick={() => setIsNavOpen(false)}
            aria-label="Cerrar menú"
            className="absolute right-[-52px] top-3 flex h-11 w-11 items-center justify-center rounded-lg bg-surface text-fg shadow-pop lg:hidden"
          >
            <IconX className="h-5 w-5" />
          </button>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-2 lg:hidden">
          <button
            onClick={() => setIsNavOpen(true)}
            aria-label="Abrir menú"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-2"
          >
            <IconMenu className="h-5 w-5" />
          </button>
          <p className="truncate text-base font-semibold text-fg" aria-hidden="true">
            {title}
          </p>
        </header>
        <main id="contenido" className="min-h-0 flex-1 overflow-y-auto" tabIndex={-1}>
          <Outlet />
        </main>
      </div>

      <div
        className={`pointer-events-none fixed right-4 flex ${isPreviewing ? "z-[60]" : "z-20"} w-[min(22.5rem,calc(100vw-2rem))] flex-col gap-2 ${
          BOTTOM_BAR_PAGES.includes(pathname) ? "bottom-36" : "bottom-4"
        }`}
      >
        <Toaster />
        <div hidden={isPreviewing}>
          <ReportRunDock />
        </div>
      </div>
      <DocumentPreview />
    </div>
  );
}
