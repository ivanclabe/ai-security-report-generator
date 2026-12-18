import { useId, useState, type ReactNode } from "react";
import { IconChevronDown } from "../icons";

/** A folded section whose summary says what is inside, so opening it is optional. */
export function Disclosure({
  title,
  summary,
  children,
  defaultOpen = false,
}: {
  title: ReactNode;
  summary?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="border-y border-line">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={id}
        className="flex w-full items-center justify-between gap-4 py-4 text-left"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-fg">{title}</span>
          {summary && <span className="mt-0.5 block text-[13px] text-fg-muted">{summary}</span>}
        </span>
        <IconChevronDown
          className={`h-4 w-4 shrink-0 text-fg-muted transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      <div id={id} hidden={!open} className="pb-6 pt-1">
        {children}
      </div>
    </div>
  );
}
