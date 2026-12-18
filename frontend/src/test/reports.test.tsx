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
  const report = (id: string, company: string, title: string): RecentReport => ({
    report_id: id, conversation_id: `c-${id}`, company, title, version: 1, format: "docx", section_count: 11, created_at: "2026-12-03T14:42:00Z",
  });

  it("groups by the month each report covers, with the company first, and filters", async () => {
    vi.mocked(api.listRecentReports).mockResolvedValue([
      report("1", "ACME Corp", "Informe Correspondiente al período de octubre de 2026."),
      report("2", "Globex Corporation", "Informe Correspondiente al período de noviembre de 2026."),
      report("3", "ACME Corp", "Un título antiguo"),
    ]);
    render(<App start="/informes" />);
    const groups = await screen.findAllByRole("rowheader");
    expect(groups.map((g) => g.textContent)).toEqual(["Noviembre 2026", "Octubre 2026", "Otros períodos"]);

    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "ACME Corp" } });
    expect(within(screen.getByRole("table")).queryByText("Globex Corporation")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Mes"), { target: { value: "2026-11" } });
    expect(screen.getByText("Ningún informe coincide")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar filtros" }));
    expect(within(screen.getByRole("table")).getByText("Globex Corporation")).toBeInTheDocument();
  });
});
