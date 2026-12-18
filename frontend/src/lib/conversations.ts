// How the assistant's conversations are named and grouped in the list.
import type { ChatMessage, ConversationSummary } from "../types";
import { conversationLabel, monthLabel } from "./period";

export const FORM_PREFIX = "[Formulario] ";

/** Asked for with the form, not written in the assistant. */
export const isFormRequest = (message: ChatMessage) =>
  message.role === "user" && message.content.startsWith(FORM_PREFIX);

const MAX_TITLE = 60;

/** A conversation is named after its first message. */
export function titleFrom(message: string): string {
  const text = message.replace(/\s+/g, " ").trim();
  if (text.length <= MAX_TITLE) return text;
  const cut = text.slice(0, MAX_TITLE);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > MAX_TITLE / 2 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:]+$/, "")}…`;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Matches what is on screen ("noviembre" finds a report titled 2026-11-01…), accents aside. */
export function matchesSearch(conversation: ConversationSummary, query: string): boolean {
  const { name, detail } = conversationLabel(conversation.title);
  return plain(`${name} ${detail ?? ""}`).includes(plain(query.trim()));
}

export interface ConversationGroup {
  label: string;
  items: ConversationSummary[];
}

/** Pinned first, then by age. Expects the list already sorted, newest first. */
export function groupConversations(list: ConversationSummary[], now = new Date()): ConversationGroup[] {
  const midnight = (daysAgo: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const groupOf = (c: ConversationSummary) => {
    if (c.is_pinned) return "Ancladas";
    const created = new Date(c.created_at);
    if (Number.isNaN(created.getTime())) return "Sin fecha";
    if (created >= midnight(0)) return "Hoy";
    if (created >= midnight(1)) return "Ayer";
    if (created >= midnight(6)) return "Últimos 7 días";
    return monthLabel(`${created.getFullYear()}-${created.getMonth() + 1}-1`);
  };
  const groups = new Map<string, ConversationSummary[]>();
  for (const c of list) {
    const label = groupOf(c);
    groups.set(label, [...(groups.get(label) ?? []), c]);
  }
  return [...groups].map(([label, items]) => ({ label, items }));
}
