import { create } from "zustand";
import { presetRange, type DateRange, type PeriodPreset } from "../lib/period";

export interface ReportDraft {
  companyId: string;
  preset: PeriodPreset;
  /** Only used when preset is "custom"; the other presets are computed from today. */
  custom: DateRange;
  /** null = the user's default (Preferencias). */
  format: "docx" | "pdf" | null;
  audience: string | null;
  /** Key of the template; null = the user's default (Preferencias). */
  template: string | null;
  categoriesText: string;
  riskLevels: string[];
}

interface ReportDraftState {
  draft: ReportDraft;
  update: (patch: Partial<ReportDraft>) => void;
}

/** What the user is about to generate. Shared by Inicio and Generar informe, so moving between them loses nothing. */
export const useReportDraftStore = create<ReportDraftState>((set) => ({
  draft: {
    companyId: "",
    preset: "previous",
    custom: { start: "", end: "" },
    format: null,
    audience: null,
    template: null,
    categoriesText: "",
    riskLevels: [],
  },
  update: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
}));

export const draftRange = (draft: ReportDraft): DateRange =>
  draft.preset === "custom" ? draft.custom : presetRange(draft.preset);
