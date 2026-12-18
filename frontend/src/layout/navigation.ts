import type { ComponentType, SVGProps } from "react";
import { IconFileText, IconHelp, IconHome, IconMessage, IconSettings } from "../components/icons";
import type { PageTab } from "../components/ui/PageTabs";

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** Routes that belong to this entry (it stays highlighted on all of them). */
  routes: string[];
}

export const ADMIN_TABS: (PageTab & { adminOnly: boolean })[] = [
  { to: "/fuente-de-datos", label: "Fuente de datos", adminOnly: false },
  { to: "/configuracion/plantillas", label: "Plantillas", adminOnly: true },
  { to: "/configuracion/proveedores-ia", label: "Proveedores de IA", adminOnly: true },
  { to: "/configuracion/evaluacion-ia", label: "Evaluación de IA", adminOnly: true },
  { to: "/observabilidad", label: "Observabilidad", adminOnly: true },
  { to: "/auditoria", label: "Auditoría", adminOnly: true },
];

export const HELP_TABS: PageTab[] = [
  { to: "/faq", label: "Preguntas frecuentes" },
  { to: "/documentacion", label: "Documentación" },
];

export const WORK_NAV: NavItem[] = [
  { to: "/", label: "Inicio", icon: IconHome, routes: ["/"] },
  { to: "/informes", label: "Informes", icon: IconFileText, routes: ["/informes"] },
  { to: "/asistente", label: "Asistente", icon: IconMessage, routes: ["/asistente"] },
];

/** Less frequent sections: one entry each, their pages are tabs inside. */
export const MORE_NAV: NavItem[] = [
  { to: "/fuente-de-datos", label: "Administración", icon: IconSettings, routes: ADMIN_TABS.map((t) => t.to) },
  { to: "/faq", label: "Ayuda", icon: IconHelp, routes: HELP_TABS.map((t) => t.to) },
];

export function pageTitle(pathname: string): string {
  if (pathname === "/informes/nuevo") return "Generar informe";
  if (pathname === "/configuracion") return "Preferencias";
  return [...WORK_NAV, ...MORE_NAV].find((i) => i.routes.includes(pathname))?.label ?? "Informes de Seguridad";
}
