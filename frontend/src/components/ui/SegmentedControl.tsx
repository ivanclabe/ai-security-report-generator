import { useId, type ReactNode } from "react";

/** Two to four exclusive options, all visible. Native radios underneath: arrow keys and screen readers just work. */
export function SegmentedControl<T extends string>({
  label,
  value,
  onChange,
  options,
  hint,
  className = "",
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  hint?: ReactNode;
  className?: string;
}) {
  const name = useId();
  return (
    <fieldset className={`min-w-0 ${className}`}>
      <legend className="mb-1.5 text-sm font-medium text-fg">{label}</legend>
      {/* more than two do not fit in one row on narrow columns (phones, or beside a side panel) */}
      <div className={`gap-1 rounded-lg bg-surface-2 p-1 ${options.length > 2 ? "grid grid-cols-2 sm:flex lg:grid xl:flex" : "flex"}`}>
        {options.map((o) => (
          <label
            key={o.value}
            className="flex h-9 flex-1 cursor-pointer items-center justify-center whitespace-nowrap rounded-md border border-transparent px-3 text-sm text-fg-muted transition-colors hover:text-fg has-[:checked]:border-line-strong has-[:checked]:bg-surface has-[:checked]:font-semibold has-[:checked]:text-fg has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-ring"
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
      {hint && <p className="mt-2 text-[13px] text-fg-subtle">{hint}</p>}
    </fieldset>
  );
}
