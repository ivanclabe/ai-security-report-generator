import type { ReactNode } from "react";
import { Spinner } from "./ui/Spinner";
import { IconAlertCircle, IconCheckCircle, IconCircle } from "./icons";
import type { SourceStep } from "../types";

export type StepState = "ok" | "failed" | "checking" | "pending";
export type ConnectionSteps = Record<SourceStep, StepState>;
export type PanelTone = "ok" | "warning" | "danger" | "neutral";

const BOX: Record<PanelTone, string> = {
  ok: "bg-success-subtle",
  warning: "bg-warning-subtle",
  danger: "bg-danger-subtle",
  neutral: "bg-surface-2",
};

const STEPS: { key: SourceStep; label: string }[] = [
  { key: "network", label: "Red y VPN" },
  { key: "login", label: "Inicio de sesión" },
  { key: "data", label: "Descarga de alertas" },
];

const STATE_LABEL: Record<StepState, string> = {
  ok: "Correcto",
  failed: "Falló",
  checking: "Comprobando…",
  pending: "Sin comprobar",
};

function StepIcon({ state }: { state: StepState }) {
  if (state === "checking") return <Spinner className="h-5 w-5 text-fg-muted" />;
  if (state === "ok") return <IconCheckCircle className="h-5 w-5 text-success" aria-hidden="true" />;
  if (state === "failed") return <IconAlertCircle className="h-5 w-5 text-danger" aria-hidden="true" />;
  return <IconCircle className="h-5 w-5 text-fg-subtle" aria-hidden="true" />;
}

/** The state of the connection: what it means in one sentence, and which of its three steps is the problem. */
export function SourceConnectionPanel({
  tone,
  title,
  detail,
  steps,
  action,
}: {
  tone: PanelTone;
  title: string;
  detail?: ReactNode;
  steps?: ConnectionSteps;
  action?: ReactNode;
}) {
  return (
    <section aria-label="Estado de la conexión" className={`rounded-xl p-5 sm:p-6 ${BOX[tone]}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div role="status" className="min-w-0 flex-1 basis-72">
          <p className="break-words text-lg font-semibold tracking-tight text-fg">{title}</p>
          {detail && <p className="mt-1 max-w-[68ch] break-words text-sm text-fg-muted">{detail}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {steps && (
        <ol className="mt-5 grid gap-x-6 gap-y-3 border-t border-fg/10 pt-4 sm:grid-cols-3">
          {STEPS.map(({ key, label }) => (
            <li key={key} className="flex items-center gap-2.5">
              <StepIcon state={steps[key]} />
              <span className="min-w-0 text-sm">
                <span className="block font-medium text-fg">{label}</span>
                <span className="block text-[13px] text-fg-muted">{STATE_LABEL[steps[key]]}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
