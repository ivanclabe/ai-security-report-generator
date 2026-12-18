import { create } from "zustand";
import * as api from "../services/api";
import type { ErrorCode, GenerateReportRequest, LLMRunInfo, ReportInfo } from "../types";
import { useConversationStore } from "./useConversationStore";

export const RUN_STEPS = ["Consultar alarmas", "Calcular indicadores", "Redactar recomendaciones", "Crear documento"];

// Progress events carry the pipeline stage that is STARTING (backend/app/services/report/pipeline.py).
const STEP_OF_NODE: Record<string, number> = {
  collect_data: 0,
  analyze_data: 1,
  generate_report_specification: 2,
  validate_report_specification: 2,
  generate_document: 3,
};

interface ReportRunState {
  phase: "idle" | "running" | "done" | "error";
  request: GenerateReportRequest | null;
  step: number;
  llm: LLMRunInfo | null;
  report: ReportInfo | null;
  conversationId: string | null;
  message: string | null;
  errorCode: ErrorCode;

  start: (request: GenerateReportRequest) => Promise<void>;
  retry: () => void;
  dismiss: () => void;
}

const IDLE = {
  phase: "idle" as const,
  request: null,
  step: 0,
  llm: null,
  report: null,
  conversationId: null,
  message: null,
  errorCode: null,
};

let currentRun = 0;

/**
 * The report being generated. It lives outside the form on purpose: the user can move around the
 * app and still see how it is going (see ReportRunDock). One at a time.
 */
export const useReportRunStore = create<ReportRunState>((set, get) => ({
  ...IDLE,

  start: async (request) => {
    if (get().phase === "running") return;
    const run = ++currentRun;
    // a run that was dismissed (or belongs to a signed-out user) must not write here any more
    const update = (patch: Partial<ReportRunState>) => run === currentRun && set(patch);
    set({ ...IDLE, phase: "running", request });
    try {
      await api.generateReport(request, (event) => {
        if (event.event === "llm") update({ llm: event });
        else if (event.event === "progress") {
          if (event.node in STEP_OF_NODE) update({ step: STEP_OF_NODE[event.node] });
        } else if (event.event === "result") {
          update({
            phase: event.status === "ready" ? "done" : "error",
            report: event.report,
            conversationId: event.conversation_id ?? null,
            message: event.message,
            errorCode: event.error_code ?? null,
            ...(event.llm ? { llm: event.llm } : {}),
          });
        }
      });
      // the connection can close without a result (server restarted mid-run)
      if (run === currentRun && get().phase === "running") {
        set({ phase: "error", message: "Se perdió la conexión antes de terminar. Revisa en Informes si llegó a generarse." });
      }
    } catch (err) {
      update({ phase: "error", message: err instanceof Error ? err.message : "Algo salió mal." });
    }
    if (run !== currentRun) return;
    const conversations = useConversationStore.getState();
    const { conversationId } = get();
    conversations.loadConversations().catch(() => {});
    if (conversationId) conversations.reloadConversation(conversationId).catch(() => {});
  },

  retry: () => {
    const { request, phase } = get();
    if (request && phase === "error") get().start(request);
  },

  dismiss: () => {
    currentRun += 1;
    set(IDLE);
  },
}));
