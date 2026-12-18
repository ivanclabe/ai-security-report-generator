import { create } from "zustand";
import * as api from "../services/api";
import type { ReportTemplate } from "../types";

interface TemplatesState {
  templates: ReportTemplate[] | null;
  error: string | null;
  load: () => Promise<void>;
}

/** The report templates, shared by the form, Preferencias and Plantillas: a change in one shows in all. */
export const useTemplatesStore = create<TemplatesState>((set) => ({
  templates: null,
  error: null,
  load: async () => {
    try {
      set({ templates: await api.listReportTemplates(), error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : "No se pudieron cargar las plantillas." });
    }
  },
}));

export const builtInTemplate = (templates: ReportTemplate[]) => templates.find((t) => !t.uploaded);

/** The template with that key when a report can be made with it now; else the built-in design. */
export const templateOrBuiltIn = (templates: ReportTemplate[], key: string | null | undefined) =>
  templates.find((t) => t.key === key && t.available !== false) ?? builtInTemplate(templates);

export const BUILT_IN_LABEL = "Diseño de Invotecsa";

/** The built-in row's name says what the report is, not how it looks. */
export const templateLabel = (template: ReportTemplate) => (template.uploaded ? template.name : BUILT_IN_LABEL);
