import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useReportDownload } from "../hooks/useReportActions";
import { isFormRequest } from "../lib/conversations";
import { conversationLabel, periodName, reportPeriod } from "../lib/period";
import { useAuthStore } from "../store/useAuthStore";
import { activeKey, useConversationStore } from "../store/useConversationStore";
import { usePreviewStore } from "../store/usePreviewStore";
import type { ChatMessage } from "../types";
import { AssistantEmptyState } from "./AssistantEmptyState";
import { Composer, type ComposerHandle } from "./Composer";
import { IconChevronDown, IconDownload, IconEye, IconMessage, IconPlus } from "./icons";
import { MessageBubble } from "./MessageBubble";
import { TurnStatus } from "./TurnStatus";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { Spinner } from "./ui/Spinner";

const EMPTY_MESSAGES: ChatMessage[] = [];

const ADJUSTMENTS = [
  { label: "Más ejecutivo", prompt: "Hazlo más ejecutivo." },
  { label: "Más técnico", prompt: "Hazlo más técnico." },
  { label: "Analizar tendencias", prompt: "Analiza las tendencias de este período." },
  { label: "Comparar con el anterior", prompt: "Compáralo con el período anterior." },
];

/** Which report this conversation is about, always in sight; on a phone, also the way to the list. */
function ContextBar({ onShowList }: { onShowList: () => void }) {
  const conversation = useConversationStore((s) => s.conversations.find((c) => c.id === s.activeConversationId));
  const report = useConversationStore((s) => s.latestReportByConversation[activeKey(s)]);
  const startNewConversation = useConversationStore((s) => s.startNewConversation);
  const { download, downloadingId } = useReportDownload();
  const preview = usePreviewStore((s) => s.open);

  const label = conversation ? conversationLabel(conversation.title) : { name: "Nueva conversación", detail: null };
  const company = label.detail ? label.name : null;
  const period = reportPeriod(report?.title);
  const detail = [period ? periodName(period) : label.detail, report ? `Versión ${report.version}` : null].filter(Boolean).join(" · ");
  const iconButton = "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-2 md:hidden";
  return (
    <div
      className={`flex min-h-16 items-center gap-2 border-b border-line py-2 pl-2 pr-4 md:gap-4 md:px-8 ${conversation ? "" : "md:hidden"}`}
    >
      <button type="button" onClick={onShowList} aria-label="Ver conversaciones" className={iconButton}>
        <IconMessage className="h-5 w-5" aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold text-fg" title={conversation?.title ?? undefined}>
          {label.name}
        </p>
        {detail && <p className="truncate text-[13px] text-fg-muted">{detail}</p>}
      </div>
      {conversation && (
        <button type="button" onClick={startNewConversation} aria-label="Nueva conversación" className={iconButton}>
          <IconPlus className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
      {report && (
        <Button
          variant="secondary"
          className="max-md:h-11 max-md:px-3"
          onClick={() => preview({ kind: "report", report, company })}
          icon={<IconEye className="h-4 w-4" aria-hidden="true" />}
        >
          <span className="max-sm:sr-only">Vista previa</span>
        </Button>
      )}
      {report && (
        <Button
          variant="secondary"
          className="max-md:h-11 max-md:px-3"
          onClick={() => download({ ...report, company })}
          loading={downloadingId === report.report_id}
          icon={<IconDownload className="h-4 w-4" aria-hidden="true" />}
        >
          <span className="max-sm:sr-only">Descargar</span>
        </Button>
      )}
    </div>
  );
}

/** When the last request got no answer, or got an error: say it, and offer to repeat it. */
function RetryNotice({ last }: { last: ChatMessage }) {
  const failure = useConversationStore((s) => s.failures[activeKey(s)]);
  const retry = useConversationStore((s) => s.retryLastMessage);
  const isAdmin = useAuthStore((s) => s.me?.is_admin);
  const button = (
    <Button size="sm" variant="secondary" onClick={retry}>
      Reintentar
    </Button>
  );
  if (failure) {
    return (
      <Alert tone="danger" title="No se pudo obtener la respuesta" action={button}>
        {failure}
      </Alert>
    );
  }
  // a report asked for with the form is followed by its own notice
  if (last.role === "user" && !isFormRequest(last)) {
    return (
      <div className="flex items-center justify-end gap-3 text-sm text-fg-muted">
        <p>Se quedó sin respuesta.</p>
        {button}
      </div>
    );
  }
  if (last.isError && last.errorCode !== "source_not_configured") {
    return (
      <div className="-mt-3 flex flex-wrap items-center gap-2 pl-11">
        {button}
        {last.errorCode === "llm_unavailable" && isAdmin && (
          <Link to="/configuracion/proveedores-ia" className="px-2 text-sm font-medium text-primary-subtle-fg hover:underline">
            Revisar proveedores de IA
          </Link>
        )}
      </div>
    );
  }
  return null;
}

/** Follows the conversation down, unless the user has gone up to read something. */
function useFollowBottom(key: string, content: unknown[]) {
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [isAway, setIsAway] = useState(false);

  const toBottom = (behavior: ScrollBehavior = "auto") => {
    following.current = true;
    ref.current?.scrollTo?.({ top: ref.current.scrollHeight, behavior });
  };
  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const away = el.scrollHeight - el.scrollTop - el.clientHeight > 80;
    following.current = !away;
    setIsAway(away);
  };
  useLayoutEffect(() => toBottom(), [key]);
  useEffect(() => {
    if (following.current) toBottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- whatever is drawn in the conversation
  }, content);
  return { ref, isAway, toBottom, onScroll };
}

export function ChatWindow({ onShowList }: { onShowList: () => void }) {
  const key = useConversationStore(activeKey);
  const messages = useConversationStore((s) => s.messagesByConversation[activeKey(s)] ?? EMPTY_MESSAGES);
  const turn = useConversationStore((s) => s.turns[activeKey(s)]);
  const failure = useConversationStore((s) => s.failures[activeKey(s)]);
  const hasReport = useConversationStore((s) => !!s.latestReportByConversation[activeKey(s)]);
  // until the list arrives it is not known whether there is a conversation to open
  const status = useConversationStore((s) =>
    s.activeConversationId
      ? s.openStatus[s.activeConversationId]
      : s.listStatus === "loading" && !s.isComposing
        ? "loading"
        : undefined,
  );
  const { selectConversation, sendUserMessage } = useConversationStore.getState();
  const composer = useRef<ComposerHandle>(null);
  const { ref, isAway, toBottom, onScroll } = useFollowBottom(key, [messages, turn, failure]);
  const last = messages.at(-1);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ContextBar onShowList={onShowList} />
      <div className="relative min-h-0 flex-1">
        <div ref={ref} onScroll={onScroll} className="h-full overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
          <div className="mx-auto flex max-w-[42.5rem] flex-col gap-6">
            {status === "loading" && messages.length === 0 ? (
              <div className="mt-16 flex flex-col items-center gap-2 text-fg-muted" role="status">
                <Spinner className="h-5 w-5 text-primary" />
                <p className="text-sm">Cargando conversación…</p>
              </div>
            ) : status === "error" ? (
              <Alert
                tone="danger"
                title="No se pudo abrir la conversación"
                action={
                  <Button size="sm" variant="secondary" onClick={() => selectConversation(key).catch(() => {})}>
                    Reintentar
                  </Button>
                }
              >
                Comprueba tu conexión e inténtalo de nuevo.
              </Alert>
            ) : last ? (
              <>
                {messages.map((m) => (
                  <MessageBubble key={m.id} message={m} />
                ))}
                {turn ? <TurnStatus turn={turn} /> : <RetryNotice last={last} />}
              </>
            ) : (
              <AssistantEmptyState onPick={(prompt, company) => composer.current?.fill(prompt, company)} />
            )}
          </div>
        </div>
        {isAway && (
          <button
            type="button"
            onClick={() => toBottom("smooth")}
            className="absolute bottom-3 left-1/2 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[13px] font-medium text-fg shadow-pop hover:bg-surface-2"
          >
            <IconChevronDown className="h-4 w-4" aria-hidden="true" />
            Ir al final
          </button>
        )}
      </div>
      <div className="px-4 pb-4 pt-2 sm:px-8 sm:pb-6">
        <div className="mx-auto max-w-[42.5rem]">
          {hasReport && !turn && (
            <div className="mb-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Ajustes rápidos">
              {ADJUSTMENTS.map(({ label, prompt }) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    toBottom();
                    sendUserMessage(prompt);
                  }}
                  className="h-9 shrink-0 rounded-full border border-line-strong px-3.5 text-[13px] font-medium text-fg transition-colors hover:bg-surface-2"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <Composer ref={composer} hasReport={hasReport} onSent={toBottom} />
        </div>
      </div>
    </div>
  );
}
