import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as api from "../services/api";
import { useLLMStore } from "../store/useLLMStore";
import { usePreferencesStore } from "../store/usePreferencesStore";
import { draftRange, useReportDraftStore } from "../store/useReportDraftStore";
import { useReportRunStore } from "../store/useReportRunStore";
import { useSourceStatusStore } from "../store/useSourceStatusStore";
import { templateOrBuiltIn, useTemplatesStore } from "../store/useTemplatesStore";
import type { Company } from "../types";

/** Everything needed to configure and start a report; the layout is up to each screen. */
export function useReportForm() {
  const navigate = useNavigate();
  const draft = useReportDraftStore((s) => s.draft);
  const update = useReportDraftStore((s) => s.update);
  const prefs = usePreferencesStore((s) => s.preferences);
  const llm = useLLMStore((s) => s.selection);
  const sourceStatus = useSourceStatusStore((s) => s.status);
  const isRunning = useReportRunStore((s) => s.phase === "running");
  const templates = useTemplatesStore((s) => s.templates) ?? [];
  const loadTemplates = useTemplatesStore((s) => s.load);
  const startRun = useReportRunStore((s) => s.start);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .listCompanies()
      .then((list) => !cancelled && setCompanies(list))
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "No se pudieron cargar las empresas."));
    loadTemplates();
    return () => {
      cancelled = true;
    };
  }, [loadTemplates]);

  const range = draftRange(draft);
  const company = companies.find((c) => c.id === draft.companyId);
  const template = templateOrBuiltIn(templates, draft.template ?? prefs.default_template);
  const format = draft.format ?? prefs.default_format;
  const audience = draft.audience ?? prefs.default_audience;
  const dateError =
    range.start && range.end && range.start > range.end ? "La fecha inicial debe ser anterior o igual a la final." : null;
  const sourceBlocked = !!sourceStatus?.provider_active && !sourceStatus.configured;
  const canSubmit = !!company && !!range.start && !!range.end && !dateError && !sourceBlocked && !isRunning;

  const blockedReason = isRunning
    ? "Espera a que termine el informe en curso."
    : sourceBlocked
      ? null // the notice at the top already explains it
      : !company
        ? "Elige una empresa para continuar."
        : !range.start || !range.end
          ? "Elige las fechas para continuar."
          : dateError;

  function submit() {
    if (!canSubmit || !company) return;
    const categories = draft.categoriesText
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
    startRun({
      company: company.name,
      start_date: range.start,
      end_date: range.end,
      template: template?.uploaded ? template.key : undefined,
      audience: audience || undefined,
      focus_categories: categories.length ? categories : undefined,
      risk_level_filter: draft.riskLevels.length ? draft.riskLevels : undefined,
      format,
      llm,
    });
    navigate("/informes");
  }

  return {
    draft,
    update,
    range,
    companies,
    company,
    templates,
    template,
    format,
    audience,
    loadError,
    dateError,
    sourceBlocked,
    sourceMissing: sourceStatus?.missing,
    canSubmit,
    blockedReason,
    submit,
  };
}
