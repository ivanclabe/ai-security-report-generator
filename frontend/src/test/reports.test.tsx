import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RecentReport, StreamEvent } from "../types";

vi.mock("../services/api", () => ({
  listCompanies: vi.fn(async () => [
    { id: "acme", name: "ACME Corp" },
    { id: "globex", name: "Globex Corporation" },
  ]),
  listReportTemplates: vi.fn(async () => [{ key: "csoc_mensual", name: "Informe de Gestión CSOC Mensual", description: null }]),
  listRecentReports: vi.fn(async () => []),
  listFailedRuns: vi.fn(async () => []),
  getReportDetails: vi.fn(),
  listConversations: vi.fn(async () => []),
  getConversation: vi.fn(),
  getSourceStatus: vi.fn(async () => null),
  getLLMCatalog: vi.fn(async () => {
    throw new Error("sin IA");
  }),
  generateReport: vi.fn(),
  downloadReport: vi.fn(async () => undefined),
}));

import { QuickGenerate } from "../components/QuickGenerate";
import { ReportForm } from "../components/ReportForm";
import { ReportRunDock } from "../components/ReportRunDock";
import { presetRange } from "../lib/period";
import { ReportsPage } from "../pages/ReportsPage";
import * as api from "../services/api";
import { useConversationStore } from "../store/useConversationStore";
import { useReportDraftStore } from "../store/useReportDraftStore";
import { useReportRunStore } from "../store/useReportRunStore";
import { useSourceStatusStore } from "../store/useSourceStatusStore";

const initialDraft = useReportDraftStore.getState().draft;

/** generateReport as a run the test drives event by event. */
function controlledRun() {
  let emit: (e: StreamEvent) => void = () => {};
  let finish: () => void = () => {};
  vi.mocked(api.generateReport).mockImplementation((_req, onEvent) => {
    emit = onEvent;
    return new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  return {
    emit: (e: object) => act(() => emit(e as StreamEvent)),
    finish: () => act(async () => finish()),
  };
}

function App({ start }: { start: string }) {
  return (
    <MemoryRouter initialEntries={[start]}>
      <Routes>
        <Route path="/" element={<QuickGenerate />} />
        <Route path="/informes/nuevo" element={<ReportForm />} />
        <Route path="/informes" element={<ReportsPage />} />
      </Routes>
      <ReportRunDock />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useReportRunStore.getState().dismiss();
  useReportDraftStore.setState({ draft: initialDraft });
  useSourceStatusStore.setState({ status: null });
});

describe("generating a report", () => {
  it("asks only for the company: the previous month and the rest come ready", async () => {
    controlledRun();
    render(<App start="/" />);
    const button = screen.getByRole("button", { name: "Generar informe" });
    expect(button).toBeDisabled();
    await screen.findByRole("option", { name: "ACME Corp" });
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "acme" } });
    fireEvent.click(button);

    const { start, end } = presetRange("previous");
    expect(vi.mocked(api.generateReport).mock.calls[0][0]).toMatchObject({
      company: "ACME Corp",
      start_date: start,
      end_date: end,
      format: "docx",
      template: undefined, // the built-in design
      focus_categories: undefined,
      risk_level_filter: undefined,
    });
    // it goes to Informes, and the progress goes along
    expect(await screen.findByRole("heading", { name: "Informes" })).toBeInTheDocument();
    expect(screen.getByText("Generando informe de ACME Corp")).toBeInTheDocument();
  });

  it("keeps what was chosen when moving from Inicio to the full form", async () => {
    render(<App start="/" />);
    await screen.findByRole("option", { name: "Globex Corporation" });
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "globex" } });
    fireEvent.change(screen.getByLabelText("Formato"), { target: { value: "pdf" } });
    fireEvent.click(screen.getByRole("button", { name: /Más opciones/ }));
    await screen.findByRole("option", { name: "Globex Corporation" });
    expect(screen.getByLabelText("Empresa")).toHaveValue("globex");
    expect(screen.getByRole("radio", { name: "PDF" })).toBeChecked();
  });

  it("other dates: refuses an inverted range", async () => {
    render(<App start="/informes/nuevo" />);
    await screen.findByRole("option", { name: "ACME Corp" });
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "acme" } });
    fireEvent.click(screen.getByRole("radio", { name: "Otras fechas" }));
    fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2026-11-20" } });
    fireEvent.change(screen.getByLabelText("Hasta"), { target: { value: "2026-11-10" } });
    expect(screen.getAllByText("La fecha inicial debe ser anterior o igual a la final.").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Generar informe" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Hasta"), { target: { value: "2026-11-25" } });
    expect(screen.getByRole("button", { name: "Generar informe" })).toBeEnabled();
  });

  it("the dock follows the run step by step and hands over the report", async () => {
    const run = controlledRun();
    render(<App start="/informes" />);
    act(() => {
      useReportRunStore.getState().start({ company: "ACME Corp", start_date: "2026-11-01", end_date: "2026-11-30", format: "pdf" });
    });
    run.emit({ event: "progress", node: "generate_report_specification", message: "" });
    expect(screen.getByText("Redactar recomendaciones").closest("li")).toHaveAttribute("aria-current", "step");

    const listed = vi.mocked(api.listRecentReports).mock.calls.length;
    run.emit({
      event: "result", status: "ready", message: "Listo", errors: [], conversation_id: "c1",
      report: { report_id: "r1", version: 1, title: "Informe Correspondiente al período de noviembre de 2026.", section_count: 11, format: "pdf" },
    });
    await run.finish();
    expect(screen.getByText("Informe de ACME Corp listo")).toBeInTheDocument();
    // the list picks it up by itself
    await waitFor(() => expect(vi.mocked(api.listRecentReports).mock.calls.length).toBeGreaterThan(listed));

    fireEvent.click(screen.getByRole("button", { name: "Descargar" }));
    await waitFor(() => expect(api.downloadReport).toHaveBeenCalledWith("r1", "ACME-Corp-Noviembre-2026-v1.pdf"));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByText("Informe de ACME Corp listo")).not.toBeInTheDocument();
  });

  it("refreshes that conversation in the assistant when the report finishes", async () => {
    const run = controlledRun();
    useConversationStore.setState({ activeConversationId: "c1", messagesByConversation: { c1: [] } });
    vi.mocked(api.getConversation).mockResolvedValue({
      id: "c1", title: null, is_pinned: false, created_at: "", report: null,
      messages: [{ id: "m", role: "assistant", content: "Tu informe está listo", created_at: "" }],
    });
    render(<App start="/informes" />);
    act(() => {
      useReportRunStore.getState().start({ company: "ACME Corp", start_date: "2026-11-01", end_date: "2026-11-30" });
    });
    run.emit({ event: "result", status: "ready", message: "", errors: [], report: null, conversation_id: "c1" });
    await run.finish();
    await waitFor(() => expect(useConversationStore.getState().messagesByConversation.c1?.[0]?.content).toBe("Tu informe está listo"));
  });

  it("explains a failure and retries with the same data", async () => {
    const run = controlledRun();
    render(<App start="/informes" />);
    const request = { company: "ACME Corp", start_date: "2026-11-01", end_date: "2026-11-30" };
    act(() => {
      useReportRunStore.getState().start(request);
    });
    run.emit({ event: "result", status: "error", message: "No se pudo generar el informe:\n- Sin conexión con la fuente.", errors: [], report: null });
    await run.finish();
    expect(screen.getByText("No se pudo generar el informe de ACME Corp")).toBeInTheDocument();
    expect(screen.getByText("Sin conexión con la fuente.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(api.generateReport).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.generateReport).mock.calls[1][0]).toEqual(request);
  });

  it("does not stay 'generating' forever when the connection drops, nor start two at once", async () => {
    const run = controlledRun();
    render(<App start="/informes" />);
    const request = { company: "ACME Corp", start_date: "2026-11-01", end_date: "2026-11-30" };
    act(() => {
      useReportRunStore.getState().start(request);
      useReportRunStore.getState().start(request);
    });
    expect(api.generateReport).toHaveBeenCalledTimes(1);
    await run.finish();
    expect(screen.getByText(/Se perdió la conexión/)).toBeInTheDocument();
  });

  it("a dismissed run (e.g. after signing out) never comes back", async () => {
    const run = controlledRun();
    render(<App start="/informes" />);
    act(() => {
      useReportRunStore.getState().start({ company: "ACME Corp", start_date: "2026-11-01", end_date: "2026-11-30" });
    });
    act(() => useReportRunStore.getState().dismiss());
    run.emit({ event: "result", status: "ready", message: "", errors: [], report: null });
    await run.finish();
    expect(useReportRunStore.getState().phase).toBe("idle");
  });
});

describe("Informes", () => {
  const report = (id: string, company: string, title: string, created_at = "2026-12-03T14:42:00Z"): RecentReport => ({
    report_id: id, conversation_id: `c-${id}`, company, title, version: 1, format: "docx", created_at,
  });

  const companies = () => within(screen.getByRole("table")).getAllByRole("row").flatMap((r) => r.querySelector("p")?.textContent ?? []);

  it("lists every report, the most recently generated first, and filters", async () => {
    vi.mocked(api.listRecentReports).mockResolvedValue([
      report("1", "ACME Corp", "Informe Correspondiente al período de noviembre de 2026.", "2026-12-01T10:00:00Z"),
      report("2", "Globex Corporation", "Informe Correspondiente al período de noviembre de 2026.", "2026-12-05T10:00:00Z"),
      report("3", "ACME Corp", "Informe Correspondiente al período de noviembre de 2026.", "2026-12-06T10:00:00+00:00"),
      report("4", "Initech", "Informe Correspondiente al período de diciembre de 2026.", "2026-12-02T10:00:00Z"),
    ]);
    render(<App start="/informes" />);
    await screen.findByRole("table");
    expect(companies()).toEqual(["ACME Corp", "Globex Corporation", "Initech", "ACME Corp"]);

    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "ACME Corp" } });
    expect(companies()).toEqual(["ACME Corp", "ACME Corp"]);
    fireEvent.change(screen.getByLabelText("Mes"), { target: { value: "2026-12" } });
    expect(screen.getByText("Ningún informe coincide")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar filtros" }));
    expect(companies()).toHaveLength(4);
  });

  it("shows the attempts that failed, with the reason, and repeats them", async () => {
    vi.mocked(api.listRecentReports).mockResolvedValue([
      report("1", "ACME Corp", "Informe Correspondiente al período de noviembre de 2026.", "2026-12-18T18:30:00Z"),
    ]);
    vi.mocked(api.listFailedRuns).mockResolvedValue([
      {
        run_id: "e1", created_at: "2026-12-18T18:26:00Z", error: "La fuente no respondió.",
        request: { company: "ACME Corp", start_date: "2026-11-01", end_date: "2026-11-30", template: null, audience: null, format: "pdf" },
      },
    ]);
    const run = controlledRun();
    render(<App start="/informes" />);
    expect(await screen.findByText("La fuente no respondió.")).toBeInTheDocument();
    expect(companies()).toEqual(["ACME Corp", "ACME Corp"]);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar ACME Corp, Noviembre 2026" }));
    expect(vi.mocked(api.generateReport).mock.calls[0][0]).toEqual({
      company: "ACME Corp", start_date: "2026-11-01", end_date: "2026-11-30", format: "pdf", llm: { provider: "auto", model: null },
    });
    await run.finish();
  });

  it("still lists the reports when the failed attempts cannot be read", async () => {
    vi.mocked(api.listRecentReports).mockResolvedValue([report("1", "ACME Corp", "Informe")]);
    vi.mocked(api.listFailedRuns).mockRejectedValue(new Error("no"));
    render(<App start="/informes" />);
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("tells what each version was generated with, and only what was recorded", async () => {
    vi.mocked(api.listRecentReports).mockResolvedValue([{ ...report("1", "ACME Corp", "Informe"), version: 2 }]);
    const version = { created_at: "2026-12-18T18:30:00Z", title: "Informe Correspondiente al período de noviembre de 2026.", format: "docx", change_summary: null };
    vi.mocked(api.getReportDetails).mockResolvedValue({
      report_id: "1",
      company: "ACME Corp",
      versions: [
        {
          ...version, version: 2, template: { name: "Plantilla 2026", deleted: true },
          run: {
            mode: "deterministic",
            llm: {
              provider: "Local", vendor: "Ollama", model: "qwen3:8b", requested_provider: "Auto", fallback_used: true,
              fallback_reason: "Tiempo agotado", input_tokens: 4200, output_tokens: 900, latency_ms: 135_600,
            },
            request: { start_date: "2026-11-01", end_date: "2026-11-30", audience: null, focus_categories: null, risk_level_filter: ["Critico"], report_requirements: null },
            generated_by: null, duration_ms: 152_000, estimated_cost_usd: null, system_version: "abc123",
          },
        },
        { ...version, version: 1, template: null, run: null },
      ],
      exchange_rate: null,
    });
    render(<App start="/informes" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Detalles de ACME Corp/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Detalles del informe" }));
    expect(await dialog.findByText("qwen3:8b")).toBeInTheDocument();
    for (const text of ["Local · Ollama", "Plantilla 2026 (ya eliminada)", "Crítico", "Todas", "1 al 30 de noviembre de 2026", "2 min 32 s", "Formulario"]) {
      expect(dialog.getByText(text)).toBeInTheDocument();
    }
    expect(dialog.getByText(/tiempo agotado/)).toBeInTheDocument();
    for (const missing of ["Por", "Costo estimado", "Petición"]) expect(dialog.queryByText(missing)).not.toBeInTheDocument();

    fireEvent.change(dialog.getByLabelText("Versión"), { target: { value: "1" } });
    expect(dialog.getByText(/No quedó registrado/)).toBeInTheDocument();
    expect(dialog.getByText("Diseño de Invotecsa")).toBeInTheDocument();
    expect(dialog.queryByText("qwen3:8b")).not.toBeInTheDocument();
    expect(dialog.queryByText("Categorías")).not.toBeInTheDocument();
  });
});
