import { useReportForm } from "../hooks/useReportForm";
import { AUDIENCES } from "../lib/constants";
import { formatLabel, longRange, shortRange } from "../lib/period";
import { describeSelection, useLLMStore } from "../store/useLLMStore";
import { CompanySelect } from "./CompanySelect";
import { LLMSelector } from "./llm/LLMSelector";
import { SourceNotConfiguredNotice } from "./SourceNotConfiguredNotice";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { Disclosure } from "./ui/Disclosure";
import { Field } from "./ui/Field";
import { SegmentedControl } from "./ui/SegmentedControl";

const RISK_LEVELS = [
  { value: "Critico", label: "Crítico" },
  { value: "Alto", label: "Alto" },
  { value: "Medio", label: "Medio" },
  { value: "Bajo", label: "Bajo" },
];

export function ReportForm() {
  const form = useReportForm();
  const { draft, update, range } = form;
  const llm = useLLMStore((s) => s.selection);
  const catalog = useLLMStore((s) => s.catalog);
  const hasRange = !!range.start && !!range.end && !form.dateError;

  const audienceLabel = AUDIENCES.find((a) => a.value === form.audience)?.label ?? "General";
  const risks = RISK_LEVELS.filter((r) => draft.riskLevels.includes(r.value)).map((r) => r.label);
  const optionsSummary = [
    `Nivel ${audienceLabel.toLowerCase()}`,
    risks.length ? `Severidad: ${risks.join(", ").toLowerCase()}` : "Todas las severidades",
    draft.categoriesText.trim() ? `Categorías: ${draft.categoriesText.trim()}` : "Todas las categorías",
    `IA: ${describeSelection(llm, catalog)}`,
  ].join(" · ");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        form.submit();
      }}
      className="pb-28 lg:pb-0"
    >
      {form.sourceBlocked && (
        <div className="mb-6">
          <SourceNotConfiguredNotice missing={form.sourceMissing} />
        </div>
      )}
      {form.loadError && (
        <Alert tone="danger" className="mb-6">
          {form.loadError}
        </Alert>
      )}

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem] xl:gap-x-16 xl:grid-cols-[minmax(0,1fr)_22.5rem]">
        <div className="space-y-7">
          <CompanySelect
            companies={form.companies}
            value={draft.companyId}
            onChange={(companyId) => update({ companyId })}
            hint={form.company?.consecutivo ? `Serie de alarmas: ${form.company.consecutivo}` : undefined}
          />

          <div>
            <SegmentedControl
              label="Período"
              value={draft.preset}
              onChange={(preset) => update({ preset, ...(preset === "custom" ? { custom: range } : {}) })}
              options={[
                { value: "previous", label: "Mes anterior" },
                { value: "current", label: "Mes actual" },
                { value: "week", label: "Últimos 7 días" },
                { value: "custom", label: "Otras fechas" },
              ]}
              hint={draft.preset !== "custom" ? longRange(range) : undefined}
            />
            {draft.preset === "custom" && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Desde" error={form.dateError}>
                  {(props) => (
                    <input
                      {...props}
                      type="date"
                      required
                      value={range.start}
                      onChange={(e) => update({ custom: { ...range, start: e.target.value } })}
                      className="field-input"
                    />
                  )}
                </Field>
                <Field label="Hasta">
                  {(props) => (
                    <input
                      {...props}
                      type="date"
                      required
                      value={range.end}
                      onChange={(e) => update({ custom: { ...range, end: e.target.value } })}
                      className="field-input"
                    />
                  )}
                </Field>
              </div>
            )}
          </div>

          <SegmentedControl
            label="Formato"
            value={form.format}
            onChange={(format) => update({ format })}
            options={[
              { value: "docx", label: "Word" },
              { value: "pdf", label: "PDF" },
            ]}
            className="sm:max-w-[16.25rem]"
          />

          <Disclosure title="Más opciones" summary={optionsSummary}>
            <div className="space-y-6">
              {form.templates.length > 1 && (
                <Field label="Tipo de informe">
                  {(props) => (
                    <select
                      {...props}
                      value={form.template?.key}
                      onChange={(e) => update({ reportType: e.target.value })}
                      className="field-input"
                    >
                      {form.templates.map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              )}
              <Field label="Nivel de detalle">
                {(props) => (
                  <select {...props} value={form.audience} onChange={(e) => update({ audience: e.target.value })} className="field-input">
                    {AUDIENCES.map((a) => (
                      <option key={a.value} value={a.value}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-fg">Severidad</legend>
                <div className="flex flex-wrap gap-2">
                  {RISK_LEVELS.map((level) => (
                    <label
                      key={level.value}
                      className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-3 text-sm text-fg-muted transition-colors hover:text-fg has-[:checked]:border-primary has-[:checked]:bg-primary-subtle has-[:checked]:text-primary-subtle-fg"
                    >
                      <input
                        type="checkbox"
                        checked={draft.riskLevels.includes(level.value)}
                        onChange={(e) =>
                          update({
                            riskLevels: e.target.checked
                              ? [...draft.riskLevels, level.value]
                              : draft.riskLevels.filter((r) => r !== level.value),
                          })
                        }
                        className="h-4 w-4 accent-[rgb(var(--primary))]"
                      />
                      {level.label}
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-[13px] text-fg-subtle">Si no eliges ninguna, se incluyen todas.</p>
              </fieldset>
              <Field label="Categorías de alertas" optional hint="Separadas por coma. Si lo dejas vacío, se incluyen todas.">
                {(props) => (
                  <input
                    {...props}
                    type="text"
                    value={draft.categoriesText}
                    onChange={(e) => update({ categoriesText: e.target.value })}
                    placeholder="Ej.: Agente desconectado, Exfiltración por servicio web"
                    className="field-input"
                  />
                )}
              </Field>
              <LLMSelector />
            </div>
          </Disclosure>
        </div>

        {/* a side panel on wide screens, a bar pinned to the bottom on phones */}
        <aside
          aria-label="Resumen"
          className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface px-4 pb-4 pt-3 lg:static lg:z-auto lg:border-0 lg:bg-transparent lg:p-0"
        >
          <div className="lg:sticky lg:top-10 lg:rounded-xl lg:bg-primary-subtle lg:p-6">
            <div className="hidden lg:block">
              <p className="text-[13px] text-fg-muted">Vas a generar</p>
              <p className="mt-1 text-base font-semibold text-fg">{form.template?.name ?? "Informe de seguridad"}</p>
              <dl className="mb-6 mt-5 grid grid-cols-[5.5rem_1fr] gap-y-3 text-sm">
                <dt className="text-fg-muted">Empresa</dt>
                <dd className="text-fg">{form.company?.name ?? "—"}</dd>
                <dt className="text-fg-muted">Período</dt>
                <dd className="text-fg">{hasRange ? shortRange(range) : "—"}</dd>
                <dt className="text-fg-muted">Formato</dt>
                <dd className="text-fg">{formatLabel(form.format)}</dd>
              </dl>
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={!form.canSubmit}>
              Generar informe
            </Button>
            <p className="mt-3 text-center text-[13px] text-fg-muted">{form.blockedReason ?? "Suele tardar de 1 a 3 minutos."}</p>
          </div>
        </aside>
      </div>
    </form>
  );
}
