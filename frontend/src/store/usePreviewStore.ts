import { create } from "zustand";
import type { ReportInfo, ReportTemplate } from "../types";

export type PreviewTarget =
  | { kind: "report"; report: Pick<ReportInfo, "report_id" | "title" | "version" | "format">; company?: string | null; conversationId?: string | null }
  | { kind: "template"; template: ReportTemplate };

interface PreviewState {
  target: PreviewTarget | null;
  open: (target: PreviewTarget) => void;
  close: () => void;
}

/** The document on screen, if any. Any screen can open one; AppShell draws it over the app. */
export const usePreviewStore = create<PreviewState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
