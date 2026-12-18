import { NavLink } from "react-router-dom";

export interface PageTab {
  to: string;
  label: string;
}

/** Tabs that are pages of their own (each with its URL). */
export function PageTabs({ tabs, label }: { tabs: PageTab[]; label: string }) {
  return (
    <nav aria-label={label} className="mb-6 flex gap-1 overflow-x-auto border-b border-line lg:mb-8">
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end
          className={({ isActive }) =>
            `-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors first:pl-0 ${
              isActive ? "border-primary text-fg" : "border-transparent text-fg-muted hover:text-fg"
            }`
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
