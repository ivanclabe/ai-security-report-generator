import type { ReactNode } from "react";
import { Page, PageHeader } from "../components/ui/PageHeader";
import { PageTabs } from "../components/ui/PageTabs";
import { useAuthStore } from "../store/useAuthStore";
import { ADMIN_TABS, HELP_TABS } from "./navigation";

/** Administración: data source, AI and system pages, one tab each. */
export function AdminPage({
  children,
  description,
  actions,
  narrow = false,
}: {
  children: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  narrow?: boolean;
}) {
  const isAdmin = useAuthStore((s) => s.me?.is_admin);
  const tabs = ADMIN_TABS.filter((t) => !t.adminOnly || isAdmin);
  return (
    <Page>
      <PageHeader title="Administración" />
      <PageTabs tabs={tabs} label="Secciones de administración" />
      {(description || actions) && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          {description && <p className="max-w-2xl text-sm text-fg-muted">{description}</p>}
          {actions}
        </div>
      )}
      {narrow ? <div className="max-w-3xl">{children}</div> : children}
    </Page>
  );
}

export function HelpPage({ children }: { children: ReactNode }) {
  return (
    <Page>
      <PageHeader title="Ayuda" />
      <PageTabs tabs={HELP_TABS} label="Secciones de ayuda" />
      {children}
    </Page>
  );
}
