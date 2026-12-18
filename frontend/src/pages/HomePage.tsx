import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { IconFileText } from "../components/icons";
import { QuickGenerate } from "../components/QuickGenerate";
import { RecentReportsList } from "../components/RecentReportsList";
import { Alert } from "../components/ui/Alert";
import { EmptyState } from "../components/ui/EmptyState";
import { Page } from "../components/ui/PageHeader";
import { Skeleton } from "../components/ui/Spinner";
import { StatusDot } from "../components/ui/StatusDot";
import { useSelectionHealth } from "../hooks/useSelectionHealth";
import * as api from "../services/api";
import { useAuthStore } from "../store/useAuthStore";
import { useReportRunStore } from "../store/useReportRunStore";
import { useSourceStatusStore } from "../store/useSourceStatusStore";
import type { RecentReport } from "../types";

/** One quiet line: is everything a report needs in place? */
function SystemStatus() {
  const source = useSourceStatusStore((s) => s.status);
  const { health } = useSelectionHealth();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
      {source &&
        (!source.provider_active ? (
          <StatusDot tone="neutral">Datos de demostración</StatusDot>
        ) : (
          <Link to="/fuente-de-datos" className="rounded hover:underline">
            <StatusDot tone={source.configured ? "ok" : "warning"}>
              {source.configured ? "Fuente de datos configurada" : "Fuente de datos sin configurar"}
            </StatusDot>
          </Link>
        ))}
      {health === "checking" && <StatusDot tone="neutral">Comprobando la IA…</StatusDot>}
      {health && health !== "checking" && (
        <span title={health.detail || undefined}>
          <StatusDot tone={health.ok ? "ok" : "danger"}>{health.ok ? "IA disponible" : `IA: ${health.label.toLowerCase()}`}</StatusDot>
        </span>
      )}
    </div>
  );
}

export function HomePage() {
  const me = useAuthStore((s) => s.me);
  const finishedRuns = useReportRunStore((s) => s.phase === "done");
  const [reports, setReports] = useState<RecentReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listRecentReports(5)
      .then((list) => !cancelled && setReports(list))
      .catch((err) => {
        if (cancelled) return;
        setReports([]);
        setError(err instanceof Error ? err.message : "No se pudieron cargar los informes.");
      });
    return () => {
      cancelled = true;
    };
  }, [finishedRuns]);

  const name = me?.display_name?.split(" ")[0] || me?.email?.split("@")[0] || "";

  return (
    <Page>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 lg:mb-8">
        <h1 className="text-2xl font-semibold tracking-tight text-fg lg:text-[28px] lg:leading-9">Hola{name ? `, ${name}` : ""}</h1>
        <SystemStatus />
      </div>

      <QuickGenerate />

      <section aria-labelledby="recientes" className="mt-10">
        <div className="flex items-center justify-between gap-4">
          <h2 id="recientes" className="text-base font-semibold text-fg">
            Informes recientes
          </h2>
          {!!reports?.length && (
            <Link to="/informes" className="rounded text-[13px] font-semibold text-primary-subtle-fg hover:underline">
              Ver todos
            </Link>
          )}
        </div>
        {reports === null ? (
          <div className="space-y-4 py-5">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : error ? (
          <Alert tone="danger" className="mt-4">
            {error}
          </Alert>
        ) : reports.length === 0 ? (
          <EmptyState
            icon={<IconFileText className="h-5 w-5" />}
            title="Aún no hay informes"
            description="El primero que generes aparecerá aquí, listo para descargar."
          />
        ) : (
          <RecentReportsList reports={reports} />
        )}
      </section>
    </Page>
  );
}
