import { useNavigate } from "react-router-dom";
import { useReportForm } from "../hooks/useReportForm";
import { monthName, presetRange, shortRange, type PeriodPreset } from "../lib/period";
import { CompanySelect } from "./CompanySelect";
import { IconChevronRight } from "./icons";
import { SourceNotConfiguredNotice } from "./SourceNotConfiguredNotice";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";

/** Inicio's one-line form: company, period, format, go. The rest lives in Generar informe. */
export function QuickGenerate() {
  const form = useReportForm();
  const navigate = useNavigate();
  const { draft, update } = form;

  if (form.sourceBlocked) return <SourceNotConfiguredNotice missing={form.sourceMissing} />;

  const presetOption = (preset: Exclude<PeriodPreset, "custom">, label: string) => (
    <option value={preset}>
      {label} · {shortRange(presetRange(preset))}
    </option>
  );
  const goToForm = (preset?: PeriodPreset) => {
    if (preset) update({ preset, custom: form.range });
    navigate("/informes/nuevo");
  };

  return (
    <form
      aria-labelledby="quick-generate"
      onSubmit={(e) => {
        e.preventDefault();
        form.submit();
      }}
      className="rounded-xl bg-primary-subtle p-5 sm:p-8"
    >
      <h2 id="quick-generate" className="text-xl font-semibold tracking-tight text-fg sm:text-2xl">
        {draft.preset === "previous" ? `Genera el informe de ${monthName(form.range.start)}` : "Genera un informe"}
      </h2>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_8rem_auto] xl:items-end">
        <CompanySelect companies={form.companies} value={draft.companyId} onChange={(companyId) => update({ companyId })} />
        <Field label="Período">
          {(props) => (
            <select
              {...props}
              value={draft.preset}
              onChange={(e) => {
                const preset = e.target.value as PeriodPreset;
                if (preset === "custom") goToForm("custom");
                else update({ preset });
              }}
              className="field-input"
            >
              {presetOption("previous", "Mes anterior")}
              {presetOption("current", "Mes actual")}
              {presetOption("week", "Últimos 7 días")}
              <option value="custom">
                {draft.preset === "custom" && form.range.start && form.range.end ? shortRange(form.range) : "Otras fechas…"}
              </option>
            </select>
          )}
        </Field>
        <Field label="Formato">
          {(props) => (
            <select
              {...props}
              value={form.format}
              onChange={(e) => update({ format: e.target.value as "docx" | "pdf" })}
              className="field-input"
            >
              <option value="docx">Word</option>
              <option value="pdf">PDF</option>
            </select>
          )}
        </Field>
        <Button type="submit" size="lg" disabled={!form.canSubmit} className="self-end">
          Generar informe
        </Button>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px]">
        <button
          type="button"
          onClick={() => goToForm()}
          className="inline-flex items-center gap-1 rounded font-medium text-primary-subtle-fg hover:underline"
        >
          Más opciones <IconChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        {(form.loadError || (form.blockedReason && draft.companyId)) && (
          <p className={form.loadError ? "font-medium text-danger" : "text-fg-muted"} role={form.loadError ? "alert" : undefined}>
            {form.loadError ?? form.blockedReason}
          </p>
        )}
      </div>
    </form>
  );
}
