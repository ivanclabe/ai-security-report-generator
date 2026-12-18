import { Link } from "react-router-dom";
import { usePopover } from "../../hooks/usePopover";
import { useAuthStore } from "../../store/useAuthStore";
import { describeSelection, PROVIDER_LABELS, useLLMStore } from "../../store/useLLMStore";
import { IconChevronDown, IconCpu } from "../icons";
import { LLMSelector } from "./LLMSelector";

/** "Which AI answers?" inside the message box; the menu opens upwards. */
export function LLMChip({ disabled = false }: { disabled?: boolean }) {
  const catalog = useLLMStore((s) => s.catalog);
  const selection = useLLMStore((s) => s.selection);
  const isAdmin = useAuthStore((s) => s.me?.is_admin);
  const { open, setOpen, ref } = usePopover();

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`IA: ${describeSelection(selection, catalog)}. Cambiar`}
        title={describeSelection(selection, catalog)}
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong px-3 text-[13px] font-medium text-fg hover:bg-surface-2 disabled:opacity-50"
      >
        <IconCpu className="h-4 w-4 text-fg-muted" aria-hidden="true" />
        {PROVIDER_LABELS[selection.provider]}
        <IconChevronDown className="h-3.5 w-3.5 text-fg-muted" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Modelo de IA"
          className="absolute bottom-full left-0 z-30 mb-2 w-[min(26rem,calc(100vw-4rem))] rounded-xl border border-line bg-surface p-4 shadow-pop"
        >
          <LLMSelector />
          <p className="mt-3 text-[13px] text-fg-subtle">
            Se usa también en tus próximos informes.{" "}
            {isAdmin && (
              <Link to="/configuracion/proveedores-ia" className="font-medium text-primary hover:underline">
                Configurar proveedores
              </Link>
            )}
          </p>
        </div>
      )}
    </div>
  );
}
