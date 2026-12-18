import { Link, useLocation } from "react-router-dom";
import {
  IconChevronRight,
  IconLogout,
  IconMoon,
  IconMore,
  IconPlus,
  IconShield,
  IconSliders,
  IconSun,
} from "../components/icons";
import { LinkButton } from "../components/ui/LinkButton";
import { usePopover } from "../hooks/usePopover";
import { useAuthStore } from "../store/useAuthStore";
import { usePreferencesStore } from "../store/usePreferencesStore";
import { MORE_NAV, WORK_NAV, type NavItem } from "./navigation";

function NavEntry({ item, onNavigate, chevron = false }: { item: NavItem; onNavigate: () => void; chevron?: boolean }) {
  const { pathname } = useLocation();
  const active = item.routes.includes(pathname);
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={`flex h-11 items-center gap-3 rounded-lg px-3 text-sm transition-colors lg:h-10 ${
        active ? "bg-nav-active font-semibold text-nav-active-fg" : "text-nav-fg hover:bg-nav-hover"
      }`}
    >
      <item.icon className={`h-5 w-5 shrink-0 ${active ? "" : "text-nav-muted"}`} strokeWidth={1.75} aria-hidden="true" />
      <span className="flex-1 truncate">{item.label}</span>
      {chevron && <IconChevronRight className="h-4 w-4 shrink-0 text-nav-muted" aria-hidden="true" />}
    </Link>
  );
}

const MENU_ITEM = "flex h-10 w-full items-center gap-3 rounded-md px-3 text-left text-sm text-fg hover:bg-surface-2";

function UserMenu({ onNavigate }: { onNavigate: () => void }) {
  const me = useAuthStore((s) => s.me);
  const signOut = useAuthStore((s) => s.signOut);
  const setTheme = usePreferencesStore((s) => s.setTheme);
  usePreferencesStore((s) => s.theme); // re-render when the theme flips
  const { open, setOpen, ref } = usePopover();
  const isDark = document.documentElement.classList.contains("dark");
  const name = me?.display_name || me?.email || "";
  const initials = name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  return (
    <div className="relative border-t border-line pt-3" ref={ref}>
      {open && (
        <div className="absolute inset-x-0 bottom-full z-10 mb-1 rounded-xl border border-line bg-surface p-1.5 shadow-pop">
          <Link
            to="/configuracion"
            className={MENU_ITEM}
            onClick={() => {
              setOpen(false);
              onNavigate();
            }}
          >
            <IconSliders className="h-4 w-4 text-fg-muted" aria-hidden="true" /> Preferencias
          </Link>
          <button type="button" className={MENU_ITEM} onClick={() => setTheme(isDark ? "light" : "dark")}>
            {isDark ? <IconSun className="h-4 w-4 text-fg-muted" aria-hidden="true" /> : <IconMoon className="h-4 w-4 text-fg-muted" aria-hidden="true" />}
            {isDark ? "Usar tema claro" : "Usar tema oscuro"}
          </button>
          <button type="button" className={MENU_ITEM} onClick={() => signOut("user")}>
            <IconLogout className="h-4 w-4 text-fg-muted" aria-hidden="true" /> Cerrar sesión
          </button>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Menú de ${name || "usuario"}`}
        className="flex w-full items-center gap-3 rounded-lg px-1 py-1.5 text-left hover:bg-nav-hover"
      >
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-xs font-semibold text-primary-subtle-fg"
        >
          {initials || "?"}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[13px] font-semibold text-nav-fg">{name}</span>
          <span className="block text-xs text-nav-muted">{me?.is_admin ? "Administrador" : "Operador"}</span>
        </span>
        <IconMore className="mr-1 h-4 w-4 shrink-0 text-nav-muted" aria-hidden="true" />
      </button>
    </div>
  );
}

export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { pathname } = useLocation();
  // where the page has a main action of its own, this one steps back
  const pageHasPrimary =
    pathname === "/" || pathname === "/informes/nuevo" || pathname === "/fuente-de-datos" || pathname.startsWith("/configuracion/");
  return (
    <div className="flex h-full w-60 flex-col border-r border-line bg-nav px-4 pb-4 pt-6">
      <Link to="/" onClick={onNavigate} className="flex items-center gap-3 rounded-lg">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500">
          <IconShield className="h-[18px] w-[18px] text-white" aria-hidden="true" />
        </span>
        <span className="truncate text-sm font-semibold text-nav-fg">Informes de Seguridad</span>
      </Link>

      <LinkButton
        to="/informes/nuevo"
        onClick={onNavigate}
        variant={pageHasPrimary ? "secondary" : "primary"}
        className="mt-6 w-full"
        icon={<IconPlus className="h-4 w-4" aria-hidden="true" />}
      >
        Generar informe
      </LinkButton>

      <nav aria-label="Principal" className="mt-6 flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="space-y-1">
          {WORK_NAV.map((item) => (
            <NavEntry key={item.to} item={item} onNavigate={onNavigate} />
          ))}
        </div>
        <div className="mt-auto space-y-1 pb-3 pt-6">
          {MORE_NAV.map((item) => (
            <NavEntry key={item.to} item={item} onNavigate={onNavigate} chevron />
          ))}
        </div>
      </nav>

      <UserMenu onNavigate={onNavigate} />
    </div>
  );
}
