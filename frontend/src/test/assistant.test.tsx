import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationSummary, StreamEvent } from "../types";

vi.mock("../services/api", () => ({
  listConversations: vi.fn(),
  getConversation: vi.fn(),
  createConversation: vi.fn(async (title?: string) => ({ id: "c-new", title: title ?? null, is_pinned: false, created_at: new Date().toISOString() })),
  renameConversation: vi.fn(async (id: string, title: string) => ({ id, title, is_pinned: false, created_at: "2026-11-02T10:00:00Z" })),
  deleteConversation: vi.fn(async () => undefined),
  setConversationPinned: vi.fn(),
  listCompanies: vi.fn(async () => [{ id: "1", name: "ACME Corp" }]),
  sendMessage: vi.fn(),
  downloadReport: vi.fn(),
  checkLLMHealth: vi.fn(),
}));

import { FormattedText } from "../components/FormattedText";
import { groupConversations, matchesSearch, titleFrom } from "../lib/conversations";
import { AssistantPage } from "../pages/AssistantPage";
import * as api from "../services/api";
import { useConversationStore } from "../store/useConversationStore";

const initial = useConversationStore.getInitialState();
const conversation = (id: string, title: string | null, created_at = "2026-11-02T10:00:00Z", is_pinned = false): ConversationSummary => ({ id, title, is_pinned, created_at });

/** Replies that end when the test says so; stopping one closes it, as the real client does. */
function controlledReplies() {
  const replies: { id: string; content: string; emit: (e: StreamEvent) => void; close: () => void }[] = [];
  vi.mocked(api.sendMessage).mockImplementation((id, content, onEvent, signal) =>
    new Promise<void>((resolve) => {
      signal?.addEventListener("abort", () => resolve());
      replies.push({ id, content, emit: onEvent, close: resolve });
    }),
  );
  return replies;
}
const answer = (message: string, extra = {}): StreamEvent => ({ event: "result", status: "answered", message, errors: [], report: null, ...extra });

const open = () => render(<MemoryRouter><AssistantPage /></MemoryRouter>);
const box = () => screen.getByRole("textbox", { name: "Mensaje" });
const write = (text: string) => {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.keyDown(box(), { key: "Enter" });
};

describe("Asistente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useConversationStore.setState(initial, true);
    vi.mocked(api.listConversations).mockResolvedValue([conversation("a", "Alarmas de Contoso"), conversation("b", "Informe — ACME Corp — 2026-11-01 a 2026-11-30")]);
    vi.mocked(api.getConversation).mockImplementation(async (id) => ({
      ...conversation(id, null), report: null,
      messages: [{ id: `${id}-1`, role: "user", content: `pregunta ${id}`, created_at: "2026-11-02T10:00:00Z" }, { id: `${id}-2`, role: "assistant", content: `respuesta ${id}`, created_at: "2026-11-02T10:01:00Z" }],
    }));
  });

  it("keeps each reply in its own conversation", async () => {
    const replies = controlledReplies();
    open();
    await screen.findByText("respuesta a");
    write("¿Cuántas críticas hubo?");
    await waitFor(() => expect(replies).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Detener" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^ACME Corp/ }));
    await screen.findByText("respuesta b");
    expect(screen.queryByRole("button", { name: "Detener" })).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Respondiendo" })).toBeInTheDocument();

    await act(async () => {
      replies[0].emit(answer("Hubo 4."));
      replies[0].close();
    });
    expect(screen.queryByText("Hubo 4.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Alarmas de Contoso/ }));
    expect(await screen.findByText("Hubo 4.")).toBeInTheDocument();
  });

  it("stops a reply and repeats the request without writing it twice", async () => {
    const replies = controlledReplies();
    open();
    await screen.findByText("respuesta a");
    write("Genera el informe");
    await waitFor(() => expect(replies).toHaveLength(1));
    fireEvent.change(box(), { target: { value: "lo siguiente" } }); // writing meanwhile is allowed
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(replies).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Detener" }));
    expect(await screen.findByText("Se quedó sin respuesta.")).toBeInTheDocument();
    expect(box()).toHaveValue("lo siguiente");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(replies).toHaveLength(2));
    expect(replies[1].content).toBe("Genera el informe");
    expect(screen.getAllByText("Genera el informe")).toHaveLength(1);
  });

  it("says when the connection is lost instead of staying silent", async () => {
    const replies = controlledReplies();
    open();
    await screen.findByText("respuesta a");
    write("Genera el informe");
    await waitFor(() => expect(replies).toHaveLength(1));
    await act(async () => replies[0].close());
    expect(await screen.findByText("Se perdió la conexión antes de terminar la respuesta.")).toBeInTheDocument();
  });

  it("does not create a conversation until the first message, and names it after it", async () => {
    const replies = controlledReplies();
    open();
    await screen.findByText("respuesta a");
    fireEvent.click(within(screen.getByRole("complementary")).getByRole("button", { name: "Nueva conversación" }));
    expect(await screen.findByText("¿Qué informe necesitas?")).toBeInTheDocument();
    expect(api.createConversation).not.toHaveBeenCalled();

    // a suggestion is written, not sent
    fireEvent.click(await screen.findByRole("button", { name: /Informe del mes pasado.*ACME Corp/ }));
    expect((box() as HTMLTextAreaElement).value).toMatch(/^Genera el informe de seguridad de ACME Corp de \w+ de \d{4}\.$/);
    expect(replies).toHaveLength(0);
    write("Informe de ACME");
    await waitFor(() => expect(replies[0]?.id).toBe("c-new"));
    expect(api.createConversation).toHaveBeenCalledWith("Informe de ACME");
    expect(screen.getByRole("button", { name: /^Informe de ACME/ })).toBeInTheDocument();
  });

  it("offers a retry when a conversation or the list cannot be loaded", async () => {
    vi.mocked(api.getConversation).mockRejectedValueOnce(new Error("sin red"));
    open();
    expect(await screen.findByText("No se pudo abrir la conversación")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("respuesta a")).toBeInTheDocument();
  });

  it("renames from the options menu; Escape leaves it as it was", async () => {
    open();
    await screen.findByText("respuesta a");
    const menu = () => {
      fireEvent.click(screen.getByRole("button", { name: "Opciones de «Alarmas de Contoso»" }));
      fireEvent.click(screen.getByRole("button", { name: "Renombrar" }));
      return screen.getByRole("textbox", { name: "Nuevo título" });
    };
    let input = menu();
    fireEvent.change(input, { target: { value: "Otro" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(api.renameConversation).not.toHaveBeenCalled();
    input = menu();
    fireEvent.change(input, { target: { value: "Contoso, noviembre" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByRole("button", { name: /^Contoso, noviembre/ })).toBeInTheDocument();
    expect(api.renameConversation).toHaveBeenCalledTimes(1);
  });
});

describe("conversation list helpers", () => {
  it("names a conversation after its first message, cut at a word", () => {
    expect(titleFrom("  Hola,\n equipo ")).toBe("Hola, equipo");
    expect(titleFrom("Genera el informe de seguridad de ACME Corp de noviembre de 2026, para gerencia.")).toBe("Genera el informe de seguridad de ACME Corp de noviembre de…");
  });

  it("groups by age with the pinned ones first", () => {
    const now = new Date(2026, 11, 18, 12);
    const at = (month: number, day: number) => new Date(2026, month - 1, day, 9).toISOString();
    const list = [conversation("p", "fija", at(6, 1), true), conversation("1", "", at(12, 18)), conversation("2", "", at(12, 17)), conversation("3", "", at(12, 13)), conversation("4", "", at(11, 30)), conversation("5", "", at(11, 2))];
    expect(groupConversations(list, now).map((g) => [g.label, g.items.length])).toEqual([["Ancladas", 1], ["Hoy", 1], ["Ayer", 1], ["Últimos 7 días", 1], ["Noviembre 2026", 2]]);
  });

  it("searches what is on screen, accents aside", () => {
    const report = conversation("r", "Informe — Compañía Ejemplo — 2026-11-01 a 2026-11-30");
    expect(matchesSearch(report, "noviembre")).toBe(true);
    expect(matchesSearch(report, "COMPANIA")).toBe(true);
    expect(matchesSearch(report, "2026-11-01")).toBe(false);
  });
});

describe("FormattedText", () => {
  it("draws lists and bold, and never markup from the answer", () => {
    const { container } = render(<FormattedText text={"Hubo **4 alarmas**:\n\n- Una\n\n- Otra con `10.0.0.1`\n\n3. Tres\n<img src=x onerror=alert(1)>"} />);
    expect(container.querySelector("strong")).toHaveTextContent("4 alarmas");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelector("ol")).toHaveAttribute("start", "3");
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("<img src=x onerror=alert(1)>");
  });
});
