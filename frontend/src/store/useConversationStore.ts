import { create } from "zustand";
import { titleFrom } from "../lib/conversations";
import * as api from "../services/api";
import type { ChatMessage, ConversationSummary, LLMRunInfo, ReportInfo } from "../types";
import { useLLMStore } from "./useLLMStore";

/** Where a conversation lives until its first message creates it on the server. */
export const NEW_CONVERSATION = "nueva";

/** A reply in progress. Each conversation has its own: you can move to another one meanwhile. */
export interface Turn {
  progress: string;
  /** Provider/model answering (updated live on a fallback). */
  llm: LLMRunInfo | null;
  startedAt: number;
  controller: AbortController;
}

type ByConversation<T> = Record<string, T>;

interface ConversationState {
  conversations: ConversationSummary[];
  listStatus: "loading" | "ready" | "error";
  /** `null` while a new conversation has not been sent yet. */
  activeConversationId: string | null;
  /** The user asked for a new conversation: do not open the latest one instead. */
  isComposing: boolean;
  messagesByConversation: ByConversation<ChatMessage[]>;
  latestReportByConversation: ByConversation<ReportInfo | null>;
  openStatus: ByConversation<"loading" | "error">;
  turns: ByConversation<Turn>;
  /** Replies that could not be obtained at all (no connection, rejected request…). */
  failures: ByConversation<string>;
  /** Text typed and not sent yet. */
  drafts: ByConversation<string>;

  loadConversations: () => Promise<void>;
  startNewConversation: () => void;
  selectConversation: (id: string) => Promise<void>;
  /** Forget what is cached: the conversation changed on the server (a report finished elsewhere). */
  reloadConversation: (id: string) => Promise<void>;
  setDraft: (text: string) => void;
  sendUserMessage: (content: string) => Promise<void>;
  /** Send the last request again: it was stopped, cut off or answered with an error. */
  retryLastMessage: () => Promise<void>;
  stopReply: () => void;
  renameConversation: (id: string, title: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  togglePinConversation: (id: string) => Promise<void>;
}

let messageCounter = 0;
function nextLocalId(prefix: string) {
  messageCounter += 1;
  return `${prefix}-local-${messageCounter}`;
}

function sortConversations(list: ConversationSummary[]): ConversationSummary[] {
  return [...list].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;
  });
}

function without<T>(record: ByConversation<T>, key: string): ByConversation<T> {
  const { [key]: _removed, ...rest } = record;
  void _removed;
  return rest;
}

function renameKey<T>(record: ByConversation<T>, from: string, to: string): ByConversation<T> {
  return from in record ? { ...without(record, from), [to]: record[from] } : record;
}

/** The conversation on screen, whether or not it exists on the server yet. */
export const activeKey = (s: Pick<ConversationState, "activeConversationId">) =>
  s.activeConversationId ?? NEW_CONVERSATION;

export const useConversationStore = create<ConversationState>((set, get) => {
  async function runTurn(content: string, { isRetry }: { isRetry: boolean }) {
    let key = activeKey(get());
    if (get().turns[key]) return;
    const controller = new AbortController();

    const append = (message: ChatMessage) =>
      set((s) => ({
        messagesByConversation: {
          ...s.messagesByConversation,
          [key]: [...(s.messagesByConversation[key] ?? []), message],
        },
      }));
    const update = (patch: Partial<Turn>) =>
      set((s) => (s.turns[key] ? { turns: { ...s.turns, [key]: { ...s.turns[key], ...patch } } } : {}));

    set((s) => ({
      turns: {
        ...s.turns,
        [key]: { progress: "Comprobando el proveedor de IA…", llm: null, startedAt: Date.now(), controller },
      },
      failures: without(s.failures, key),
    }));
    const last = get().messagesByConversation[key]?.at(-1);
    if (!(isRetry && last?.role === "user")) {
      append({ id: nextLocalId("user"), role: "user", content, created_at: new Date().toISOString() });
    }

    let answered = false;
    try {
      if (key === NEW_CONVERSATION) {
        const created = await api.createConversation(titleFrom(content));
        set((s) => ({
          conversations: sortConversations([created, ...s.conversations]),
          messagesByConversation: renameKey(s.messagesByConversation, NEW_CONVERSATION, created.id),
          turns: renameKey(s.turns, NEW_CONVERSATION, created.id),
          drafts: renameKey(s.drafts, NEW_CONVERSATION, created.id),
          ...(s.activeConversationId === null ? { activeConversationId: created.id, isComposing: false } : {}),
        }));
        key = created.id;
      } else if (get().conversations.some((c) => c.id === key && !c.title)) {
        get().renameConversation(key, titleFrom(content)).catch(() => {});
      }
      if (controller.signal.aborted) return;

      await api.sendMessage(
        key,
        content,
        (event) => {
          if (event.event === "llm") update({ llm: event });
          else if (event.event === "progress") update({ progress: event.message });
          else if (event.event === "result") {
            answered = true;
            append({
              id: nextLocalId("assistant"),
              role: "assistant",
              content: event.message,
              created_at: new Date().toISOString(),
              report: event.report,
              isError: event.status === "error",
              errorCode: event.error_code ?? null,
              llm: event.llm ?? null,
            });
            if (event.report) {
              const report = event.report;
              set((s) => ({ latestReportByConversation: { ...s.latestReportByConversation, [key]: report } }));
            }
          }
        },
        controller.signal,
        useLLMStore.getState().selection,
      );
      // the connection can close without a result (server restarted mid-reply)
      if (!answered && !controller.signal.aborted) throw new Error("Se perdió la conexión antes de terminar la respuesta.");
    } catch (err) {
      if (!answered && !controller.signal.aborted) {
        const message = err instanceof Error ? err.message : "Algo salió mal. Intenta de nuevo.";
        set((s) => ({ failures: { ...s.failures, [key]: message } }));
      }
    } finally {
      set((s) => ({ turns: without(s.turns, key) }));
    }
  }

  return {
    conversations: [],
    listStatus: "loading",
    activeConversationId: null,
    isComposing: false,
    messagesByConversation: {},
    latestReportByConversation: {},
    openStatus: {},
    turns: {},
    failures: {},
    drafts: {},

    loadConversations: async () => {
      try {
        const conversations = sortConversations(await api.listConversations());
        set({ conversations, listStatus: "ready" });
      } catch (err) {
        // what was already listed is still good
        if (get().conversations.length === 0) set({ listStatus: "error" });
        throw err;
      }
      const { activeConversationId, isComposing, conversations, turns } = get();
      if (!activeConversationId && !isComposing && !turns[NEW_CONVERSATION] && conversations.length > 0) {
        await get().selectConversation(conversations[0].id);
      }
    },

    // Nothing is created on the server until the first message: no empty conversations pile up.
    startNewConversation: () =>
      set((s) =>
        s.turns[NEW_CONVERSATION]
          ? { activeConversationId: null, isComposing: true }
          : {
              activeConversationId: null,
              isComposing: true,
              messagesByConversation: without(s.messagesByConversation, NEW_CONVERSATION),
              failures: without(s.failures, NEW_CONVERSATION),
            },
      ),

    selectConversation: async (id) => {
      set({ activeConversationId: id, isComposing: false });
      if (get().messagesByConversation[id]) return;
      set((s) => ({ openStatus: { ...s.openStatus, [id]: "loading" } }));
      try {
        const detail = await api.getConversation(id);
        const messages: ChatMessage[] = detail.messages.map(({ id, role, content, created_at }) => ({
          id,
          role,
          content,
          created_at,
        }));
        // Reopening a conversation shows the same download card it showed live: under the last
        // message that delivered a report (later ones may just answer questions about it).
        if (detail.report) {
          const replies = messages.filter((m) => m.role === "assistant");
          const delivery = replies.filter((m) => /está listo — \d+ secciones/.test(m.content)).at(-1) ?? replies.at(-1);
          if (delivery) delivery.report = detail.report;
        }
        set((s) => ({
          messagesByConversation: { ...s.messagesByConversation, [id]: messages },
          latestReportByConversation: { ...s.latestReportByConversation, [id]: detail.report },
          openStatus: without(s.openStatus, id),
        }));
      } catch (err) {
        set((s) => ({ openStatus: { ...s.openStatus, [id]: "error" } }));
        throw err;
      }
    },

    reloadConversation: async (id) => {
      set((s) => ({ messagesByConversation: without(s.messagesByConversation, id) }));
      if (get().activeConversationId === id) await get().selectConversation(id);
    },

    setDraft: (text) => set((s) => ({ drafts: { ...s.drafts, [activeKey(s)]: text } })),

    sendUserMessage: (content) => runTurn(content, { isRetry: false }),

    retryLastMessage: async () => {
      const request = (get().messagesByConversation[activeKey(get())] ?? []).filter((m) => m.role === "user").at(-1);
      if (request) await runTurn(request.content, { isRetry: true });
    },

    stopReply: () => get().turns[activeKey(get())]?.controller.abort(),

    renameConversation: async (id, title) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const updated = await api.renameConversation(id, trimmed);
      set((s) => ({ conversations: sortConversations(s.conversations.map((c) => (c.id === id ? updated : c))) }));
    },

    togglePinConversation: async (id) => {
      const current = get().conversations.find((c) => c.id === id);
      if (!current) return;
      const updated = await api.setConversationPinned(id, !current.is_pinned);
      set((s) => ({ conversations: sortConversations(s.conversations.map((c) => (c.id === id ? updated : c))) }));
    },

    deleteConversation: async (id) => {
      await api.deleteConversation(id);
      get().turns[id]?.controller.abort();
      set((s) => ({
        conversations: s.conversations.filter((c) => c.id !== id),
        messagesByConversation: without(s.messagesByConversation, id),
        latestReportByConversation: without(s.latestReportByConversation, id),
        failures: without(s.failures, id),
        drafts: without(s.drafts, id),
      }));
      if (get().activeConversationId !== id) return;
      const next = get().conversations[0];
      if (next) await get().selectConversation(next.id).catch(() => {}); // the screen says it, with a retry
      else get().startNewConversation();
    },
  };
});
