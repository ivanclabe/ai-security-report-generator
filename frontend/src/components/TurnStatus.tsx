import { useEffect, useState } from "react";
import type { Turn } from "../store/useConversationStore";
import { PROVIDER_LABELS } from "../store/useLLMStore";
import { Spinner } from "./ui/Spinner";

function useElapsed(since: number): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** What the assistant is doing right now, for how long, and which AI is doing it. */
export function TurnStatus({ turn }: { turn: Turn }) {
  const elapsed = useElapsed(turn.startedAt);
  const fallback = turn.llm?.last_fallback;
  return (
    <div className="flex items-start gap-3 text-sm">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center">
        <Spinner className="h-4 w-4 text-primary" />
      </span>
      <div className="min-w-0 pt-1.5">
        <p className="text-fg">
          <span role="status">{turn.progress.replace(/\.{3}$/, "…")}</span>{" "}
          <span className="tabular-nums text-fg-muted" aria-hidden="true">{elapsed}</span>
        </p>
        {turn.llm && (
          <p className="mt-0.5 truncate text-[13px] text-fg-muted">
            {turn.llm.provider_label} · {turn.llm.model}
          </p>
        )}
        {fallback && (
          <p className="mt-0.5 text-[13px] text-warning-fg">
            Cambio de IA: {PROVIDER_LABELS[fallback.from] ?? fallback.from} → {PROVIDER_LABELS[fallback.to] ?? fallback.to} (
            {fallback.reason_label.toLowerCase()})
          </p>
        )}
      </div>
    </div>
  );
}
