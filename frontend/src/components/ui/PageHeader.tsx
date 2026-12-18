import type { ReactNode } from "react";

/** Page title. On small screens the top bar already shows it, so there it is only for screen readers. */
export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="text-2xl font-semibold tracking-tight text-fg max-lg:sr-only lg:text-[28px] lg:leading-9">{children}</h1>;
}

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  // with only a title, small screens show nothing here (the top bar has it): no empty gap either
  return (
    <div className={`flex flex-wrap items-end justify-between gap-4 lg:mb-8 ${description || actions ? "mb-6" : ""}`}>
      <div className="min-w-0">
        <PageTitle>{title}</PageTitle>
        {description && <p className="max-w-2xl text-sm text-fg-muted lg:mt-1">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Every page shares the same left edge; "narrow" only limits how wide its content grows. */
export function Page({ children, width = "default" }: { children: ReactNode; width?: "default" | "narrow" }) {
  return (
    <div className="mx-auto w-full max-w-[70rem] px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
      {width === "narrow" ? <div className="max-w-3xl">{children}</div> : children}
    </div>
  );
}
