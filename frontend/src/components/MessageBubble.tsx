import { useState } from "react";
import { FORM_PREFIX, isFormRequest } from "../lib/conversations";
import { formatDateTime } from "../lib/format";
import { toast } from "../store/useToastStore";
import type { ChatMessage } from "../types";
import { FormattedText } from "./FormattedText";
import { IconAlertCircle, IconCheck, IconCopy, IconShield } from "./icons";
import { ReportCard } from "./ReportCard";
import { SourceNotConfiguredNotice } from "./SourceNotConfiguredNotice";

/** Reports asked for with the form leave a technical line in the conversation: say it plainly. */
const readable = (message: ChatMessage) =>
  isFormRequest(message)
    ? message.content
        .slice(FORM_PREFIX.length)
        .replace(/ \| Tipo: \w+/, "")
        .replaceAll(" | ", " · ")
    : message.content;

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("No se pudo copiar. Selecciona el texto y cópialo a mano.", "error");
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="-ml-2 inline-flex h-8 items-center gap-1.5 rounded-md px-2 hover:bg-surface-2 hover:text-fg max-md:h-11"
    >
      {copied ? <IconCheck className="h-4 w-4 text-success" aria-hidden="true" /> : <IconCopy className="h-4 w-4" aria-hidden="true" />}
      <span aria-live="polite">{copied ? "Copiado" : "Copiar"}</span>
    </button>
  );
}

export function MessageBubble({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p
          className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-surface-2 px-4 py-3 text-sm leading-relaxed text-fg"
          title={message.created_at ? formatDateTime(message.created_at) : undefined}
        >
          {readable(message)}
        </p>
      </div>
    );
  }
  const { llm } = message;
  return (
    <div className="flex items-start gap-3">
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
          message.isError ? "bg-danger-subtle text-danger" : "bg-brand-500 text-white"
        }`}
        aria-hidden="true"
      >
        {message.isError ? <IconAlertCircle className="h-4 w-4" /> : <IconShield className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        {message.isError ? (
          <div className="whitespace-pre-wrap break-words rounded-xl bg-danger-subtle px-4 py-3 text-sm leading-relaxed text-danger-fg">
            {message.content}
          </div>
        ) : (
          <div className="pt-1.5 text-sm leading-relaxed text-fg">
            <FormattedText text={message.content} />
          </div>
        )}
        {message.errorCode === "source_not_configured" && (
          <div className="mt-2">
            <SourceNotConfiguredNotice compact />
          </div>
        )}
        {message.report && <ReportCard report={message.report} />}
        {!message.isError && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px] text-fg-muted">
            <CopyButton text={message.content} />
            {message.created_at && <time dateTime={message.created_at}>{formatDateTime(message.created_at)}</time>}
            {llm && (
              <span className="min-w-0 truncate" title={`Proveedor solicitado: ${llm.requested_label}`}>
                {llm.provider_label} · {llm.model}
                {llm.switched && llm.last_fallback ? ` (tras cambio por ${llm.last_fallback.reason_label.toLowerCase()})` : ""}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
