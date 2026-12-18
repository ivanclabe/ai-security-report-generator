import type { ReactNode } from "react";

const TONES = { ok: "bg-success", warning: "bg-warning", danger: "bg-danger", neutral: "bg-fg-subtle" } as const;

/** Quiet one-line status: a dot plus words (never colour alone). */
export function StatusDot({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className="flex items-start gap-2 text-[13px] leading-5 text-fg-muted">
      <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONES[tone]}`} />
      {children}
    </span>
  );
}
