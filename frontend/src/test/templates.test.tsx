import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Me, ReportTemplate } from "../types";

const BUILT_IN: ReportTemplate = { key: "csoc_mensual", name: "Informe de Gestión CSOC Mensual", uploaded: false, available: true };
const ACME: ReportTemplate = { key: "word-0123456789ab", name: "Plantilla ACME", uploaded: true, available: true };
const LOST: ReportTemplate = { key: "word-ffffffffffff", name: "Perdida", uploaded: true, available: false };

vi.mock("../services/api", () => ({
  listCompanies: vi.fn(async () => [{ id: "acme", name: "ACME Corp" }]),
  listReportTemplates: vi.fn(),
  getTemplateMarkers: vi.fn(async () => ({ blocks: [], texts: [] })),
  uploadReportTemplate: vi.fn(),
  deleteReportTemplate: vi.fn(async () => undefined),
  savePreferences: vi.fn(async (p) => p),
  getReportPreview: vi.fn(async () => new Blob(["%PDF"])),
  getTemplatePreview: vi.fn(async () => new Blob(["%PDF"])),
  getSourceStatus: vi.fn(async () => null),
  getLLMCatalog: vi.fn(async () => {
    throw new Error("sin IA");
  }),
  generateReport: vi.fn(async () => undefined),
  downloadReport: vi.fn(async () => undefined),
}));
// jsdom has no canvas: what it draws is checked in the browser
vi.mock("../components/PdfPages", () => ({
  default: ({ onPage }: { onPage: (page: number, total: number) => void }) => (
    <button onClick={() => onPage(2, 12)}>páginas del documento</button>
  ),
}));

import { DocumentPreview } from "../components/DocumentPreview";
import { ReportForm } from "../components/ReportForm";
import { TemplatesPage } from "../pages/TemplatesPage";
import * as api from "../services/api";
import { useAuthStore } from "../store/useAuthStore";
import { DEFAULT_PREFERENCES, usePreferencesStore } from "../store/usePreferencesStore";
import { usePreviewStore } from "../store/usePreviewStore";
import { useReportDraftStore } from "../store/useReportDraftStore";
import { useTemplatesStore } from "../store/useTemplatesStore";

const initialDraft = useReportDraftStore.getState().draft;

const show = (page: React.ReactNode) =>
  render(
    <MemoryRouter>
      {page}
      <DocumentPreview />
    </MemoryRouter>,
  );

function asAdmin(isAdmin: boolean) {
  useAuthStore.setState({ me: { is_admin: isAdmin } as Me });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listReportTemplates).mockResolvedValue([BUILT_IN, ACME, LOST]);
  useTemplatesStore.setState({ templates: null, error: null });
  usePreferencesStore.setState({ preferences: DEFAULT_PREFERENCES });
  useReportDraftStore.setState({ draft: initialDraft });
  usePreviewStore.getState().close();
  asAdmin(true);
});

async function generateAndGetRequest() {
  await screen.findByRole("option", { name: "ACME Corp" });
  fireEvent.change(screen.getByLabelText(/^Empresa/), { target: { value: "acme" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Generar informe" })[0]);
  await waitFor(() => expect(api.generateReport).toHaveBeenCalled());
  return vi.mocked(api.generateReport).mock.calls[0][0];
}

describe("choosing a template", () => {
  it("starts on the built-in design and sends the one picked", async () => {
    show(<ReportForm />);
    await screen.findByRole("option", { name: "Plantilla ACME" });
    const select = screen.getByLabelText("Plantilla");
    expect(select).toHaveDisplayValue("Diseño de Invotecsa");
    expect(screen.queryByRole("option", { name: "Perdida" })).toBeNull(); // its file is missing
    fireEvent.change(select, { target: { value: ACME.key } });
    expect((await generateAndGetRequest()).template).toBe(ACME.key);
  });

  it("uses the person's own default", async () => {
    usePreferencesStore.setState({ preferences: { ...DEFAULT_PREFERENCES, default_template: ACME.key } });
    show(<ReportForm />);
    await waitFor(() => expect(screen.getByLabelText("Plantilla")).toHaveDisplayValue("Plantilla ACME"));
    expect((await generateAndGetRequest()).template).toBe(ACME.key);
  });

  it("falls back to the built-in design when the default was deleted", async () => {
    usePreferencesStore.setState({ preferences: { ...DEFAULT_PREFERENCES, default_template: "word-aaaaaaaaaaaa" } });
    show(<ReportForm />);
    await waitFor(() => expect(screen.getByLabelText("Plantilla")).toHaveDisplayValue("Diseño de Invotecsa"));
    expect((await generateAndGetRequest()).template).toBeUndefined();
  });

  it("only administrators can add one", async () => {
    asAdmin(false);
    show(<ReportForm />);
    await screen.findByRole("option", { name: "Plantilla ACME" });
    expect(screen.queryByRole("button", { name: "Cargar una de Word" })).toBeNull();
  });

  it("adds one from the form and leaves it selected", async () => {
    const added = { ...ACME, key: "word-bbbbbbbbbbbb", name: "Carta nueva", markers: [] };
    vi.mocked(api.uploadReportTemplate).mockImplementation(async () => {
      vi.mocked(api.listReportTemplates).mockResolvedValue([BUILT_IN, ACME, added]);
      return added;
    });
    show(<ReportForm />);
    await screen.findByRole("option", { name: "Plantilla ACME" });
    fireEvent.click(screen.getByRole("button", { name: "Cargar una de Word" }));

    const dialog = screen.getByRole("dialog");
    const input = within(dialog).getByLabelText("Archivo de Word");
    fireEvent.change(input, { target: { files: [new File(["x"], "vieja.doc")] } });
    expect(within(dialog).getByRole("alert")).toHaveTextContent("formato .docx");

    const file = new File(["x"], "Carta_nueva.docx");
    fireEvent.change(input, { target: { files: [file] } });
    expect(within(dialog).getByLabelText(/^Nombre/)).toHaveValue("Carta nueva");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cargar plantilla" }));
    expect(await screen.findByText(/No tiene marcadores/)).toBeInTheDocument();
    expect(api.uploadReportTemplate).toHaveBeenCalledWith("Carta nueva", file);
    fireEvent.click(screen.getByRole("button", { name: "Listo" }));
    expect(screen.getByLabelText("Plantilla")).toHaveDisplayValue("Carta nueva");
  });

  it("shows why the server rejected a file and keeps it to correct", async () => {
    vi.mocked(api.uploadReportTemplate).mockRejectedValue(new Error("No reconozco {{compañia}}."));
    show(<ReportForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Cargar una de Word" }));
    fireEvent.change(screen.getByLabelText("Archivo de Word"), { target: { files: [new File(["x"], "a.docx")] } });
    fireEvent.click(screen.getByRole("button", { name: "Cargar plantilla" }));
    expect(await screen.findByText("No reconozco {{compañia}}.")).toBeInTheDocument();
    expect(screen.getByText("a.docx")).toBeInTheDocument();
  });
});

describe("Plantillas", () => {
  it("sets the default and deletes only after confirming", async () => {
    show(<TemplatesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Usar Plantilla ACME por defecto" }));
    await waitFor(() => expect(usePreferencesStore.getState().preferences.default_template).toBe(ACME.key));

    fireEvent.click(screen.getByRole("button", { name: "Eliminar Plantilla ACME" }));
    expect(api.deleteReportTemplate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Eliminar plantilla" }));
    await waitFor(() => expect(api.deleteReportTemplate).toHaveBeenCalledWith(ACME.key));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("never offers to delete the built-in design", async () => {
    show(<TemplatesPage />);
    await screen.findByText("Diseño de Invotecsa");
    expect(screen.queryByRole("button", { name: "Eliminar Diseño de Invotecsa" })).toBeNull();
  });
});

describe("preview", () => {
  const report = { report_id: "r1", title: "Informe", version: 2, format: "docx" };

  it("shows the document, downloads it and closes with Escape", async () => {
    show(<p>app</p>);
    act(() => usePreviewStore.getState().open({ kind: "report", report, company: "ACME Corp" }));
    const dialog = screen.getByRole("dialog", { name: "Vista previa: ACME Corp" });
    fireEvent.click(await within(dialog).findByText("páginas del documento"));
    expect(within(dialog).getByText("Página 2 de 12")).toBeInTheDocument();
    expect(api.downloadReport).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Descargar" }));
    await waitFor(() => expect(api.downloadReport).toHaveBeenCalled());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("explains a failure, can retry and still lets you download", async () => {
    vi.mocked(api.getReportPreview).mockRejectedValueOnce(new Error("LibreOffice no está instalado."));
    show(<p>app</p>);
    act(() => usePreviewStore.getState().open({ kind: "report", report }));
    expect(await screen.findByText("LibreOffice no está instalado.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Descargar" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("páginas del documento")).toBeInTheDocument();
  });
});
