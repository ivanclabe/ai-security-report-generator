import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ObservabilitySummary, SourceSettings } from "../types";

vi.mock("../services/api", () => ({
  getSourceSettings: vi.fn(),
  testSourceSettings: vi.fn(),
  getSourceReachability: vi.fn(),
  saveSourceSettings: vi.fn(),
  getObservabilitySummary: vi.fn(),
  getSourceStatus: vi.fn(async () => ({ configured: true, missing: [], host: "10.2.85.8", uses_https: false, origin: "app", provider_active: true })),
}));

import * as api from "../services/api";
import { SourceSettingsPage } from "../pages/SourceSettingsPage";
import { useAuthStore } from "../store/useAuthStore";

const stored: SourceSettings = {
  scheme: "http",
  host: "10.2.85.8",
  base_path: "/ProyectoSOC/views",
  alarms_path: "/detallado_alarmas.php",
  notifications_path: "/indicadores.php",
  alarms_url: "http://10.2.85.8/ProyectoSOC/views/detallado_alarmas.php",
  notifications_url: "http://10.2.85.8/ProyectoSOC/views/indicadores.php",
  username: "analista.demo",
  password_set: true,
  verify_tls: true,
  timeout_seconds: 30,
  alarms_limit: 1000,
  reconcile_indicators: true,
  origin: "app",
  revision: 3,
  updated_at: "2026-10-02T10:00:00Z",
  updated_by: "user-admin",
  provider_active: true,
  encryption_ready: true,
};

function renderPage() {
  return render(
    <MemoryRouter>
      <SourceSettingsPage />
    </MemoryRouter>,
  );
}

describe("Fuente de Datos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getSourceSettings).mockResolvedValue(stored);
    vi.mocked(api.getObservabilitySummary).mockRejectedValue(new Error("sin datos"));
    vi.mocked(api.getSourceReachability).mockResolvedValue({ host: "10.2.85.8", reachable: true });
    useAuthStore.setState({ me: { email: "a@soc.test", display_name: "A", role: "admin", is_admin: true } });
  });

  it("shows the configuration with a masked, empty password field and an http warning", async () => {
    renderPage();
    expect(await screen.findByDisplayValue("10.2.85.8")).toBeInTheDocument();
    expect(screen.getByLabelText("Contraseña")).toHaveValue("");
    expect(screen.getByPlaceholderText("•••••••• (guardada)")).toBeInTheDocument();
    expect(screen.getByText(/Conexión sin cifrar/)).toBeInTheDocument();
    expect(screen.getByText("http://10.2.85.8/ProyectoSOC/views/detallado_alarmas.php")).toBeInTheDocument();
    expect(await screen.findByText("Hay red con 10.2.85.8; falta probar el acceso")).toBeInTheDocument();
    // nothing to save yet: the save bar only shows up with changes
    expect(screen.queryByRole("button", { name: "Guardar cambios" })).not.toBeInTheDocument();
  });

  it("changing only the IP saves with the current revision and keeps the stored password", async () => {
    vi.mocked(api.saveSourceSettings).mockResolvedValue({
      saved: true,
      test: { ok: true, failed_step: null, message: "Conexión correcta con 10.2.85.9.", login_method: "form", elapsed_seconds: 0.7 },
      settings: { ...stored, host: "10.2.85.9", revision: 4 },
    });
    renderPage();
    fireEvent.change(await screen.findByDisplayValue("10.2.85.8"), { target: { value: "10.2.85.9" } });
    expect(screen.getByText("http://10.2.85.9/ProyectoSOC/views/indicadores.php")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(api.saveSourceSettings).toHaveBeenCalled());
    const [input, opts] = vi.mocked(api.saveSourceSettings).mock.calls[0];
    expect(input.host).toBe("10.2.85.9");
    expect(input.password).toBe("");
    expect(opts).toEqual({ skipTest: false, revision: 3 });
    expect(await screen.findByText("Conectada a 10.2.85.9")).toBeInTheDocument();
    expect(screen.getByText(/Conexión correcta con 10\.2\.85\.9/)).toBeInTheDocument();
  });

  it("offers to save without testing when the connection test fails", async () => {
    vi.mocked(api.saveSourceSettings).mockResolvedValueOnce({
      saved: false,
      test: { ok: false, failed_step: "network", message: "No se pudo conectar a 10.2.85.9.", login_method: null, elapsed_seconds: null },
      settings: stored,
    });
    renderPage();
    fireEvent.change(await screen.findByDisplayValue("10.2.85.8"), { target: { value: "10.2.85.9" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByText(/No se guardó: no hay red hacia 10\.2\.85\.9/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar sin probar" })).toBeInTheDocument();
  });

  it("operators only see the status, never the settings form", async () => {
    useAuthStore.setState({ me: { email: "o@soc.test", display_name: "O", role: "operator", is_admin: false } });
    renderPage();
    expect(await screen.findByText(/Solo un administrador puede cambiar/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
    expect(api.getSourceSettings).not.toHaveBeenCalled();
  });

  const summaryWith = (event: object) =>
    ({ source: { last_event: { occurred_at: new Date().toISOString(), message: "", context: { host: "10.2.85.8" }, ...event } } }) as unknown as ObservabilitySummary;

  it("says first whether the source is reachable, from its last real contact", async () => {
    vi.mocked(api.getObservabilitySummary).mockResolvedValue(summaryWith({ status: "ok" }));
    renderPage();
    expect(await screen.findByText("Conectada a 10.2.85.8")).toBeInTheDocument();
  });

  it("shows the last failure, and ignores contacts with a previous address", async () => {
    vi.mocked(api.getObservabilitySummary).mockResolvedValueOnce(summaryWith({ status: "error", message: "Tiempo de espera agotado" }));
    const { unmount } = renderPage();
    expect(await screen.findByText("El último intento con 10.2.85.8 falló")).toBeInTheDocument();
    expect(screen.getByText(/Tiempo de espera agotado/)).toBeInTheDocument();
    unmount();

    vi.mocked(api.getObservabilitySummary).mockResolvedValueOnce(summaryWith({ status: "ok", context: { host: "10.9.9.9" } }));
    renderPage();
    expect(await screen.findByText("Hay red con 10.2.85.8; falta probar el acceso")).toBeInTheDocument();
    await waitFor(() => expect(api.getObservabilitySummary).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/Conectada a/)).not.toBeInTheDocument();
  });

  it("without a network path it points at the VPN, not at the credentials", async () => {
    vi.mocked(api.getSourceReachability).mockResolvedValue({ host: "10.2.85.8", reachable: false });
    vi.mocked(api.getObservabilitySummary).mockResolvedValue(
      summaryWith({ status: "error", message: "rechazó el inicio de sesión", context: { host: "10.2.85.8", failed_step: "login" } }),
    );
    renderPage();
    expect(await screen.findByText("No hay red hacia 10.2.85.8")).toBeInTheDocument();
    expect(screen.getByText(/Conecta la VPN del cliente/)).toBeInTheDocument();
    expect(screen.getByText("Red y VPN").parentElement).toHaveTextContent("Falló");
    expect(screen.getByText("Inicio de sesión").parentElement).toHaveTextContent("Sin comprobar");
  });

  it("a rejected login marks that step and shows what the source answered", async () => {
    vi.mocked(api.testSourceSettings).mockResolvedValue({
      ok: false, failed_step: "login", message: "La fuente respondió: «Cuenta bloqueada».", login_method: null, elapsed_seconds: null,
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Probar conexión" }));
    expect(await screen.findByText("10.2.85.8 no permitió iniciar sesión")).toBeInTheDocument();
    expect(screen.getByText(/Cuenta bloqueada/)).toBeInTheDocument();
    expect(screen.getByText("Red y VPN").parentElement).toHaveTextContent("Correcto");
    expect(screen.getByText("Inicio de sesión").parentElement).toHaveTextContent("Falló");
  });

  it("notices by itself that the VPN came back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.mocked(api.getSourceReachability).mockResolvedValueOnce({ host: "10.2.85.8", reachable: false });
      renderPage();
      expect(await screen.findByText("No hay red hacia 10.2.85.8")).toBeInTheDocument();
      await vi.advanceTimersByTimeAsync(10_500);
      expect(await screen.findByText("Hay red con 10.2.85.8; falta probar el acceso")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
