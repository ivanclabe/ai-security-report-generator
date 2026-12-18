import { useRef, useState } from "react";
import { usePopover } from "../hooks/usePopover";
import { formatDateTime } from "../lib/format";
import { groupConversations, matchesSearch } from "../lib/conversations";
import { conversationLabel } from "../lib/period";
import { useConversationStore } from "../store/useConversationStore";
import { toast } from "../store/useToastStore";
import type { ConversationSummary } from "../types";
import { IconEdit, IconMore, IconPin, IconPlus, IconSearch, IconTrash, IconX } from "./icons";
import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";
import { Spinner } from "./ui/Spinner";

const report = (err: unknown, fallback: string) => toast(err instanceof Error ? err.message : fallback, "error");

function RowMenu({ name, pinned, onPin, onRename, onDelete }: {
  name: string;
  pinned: boolean;
  onPin: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const { open, setOpen, ref } = usePopover();
  const [upwards, setUpwards] = useState(false);
  const item = "flex h-10 w-full items-center gap-2.5 rounded-md px-3 text-left text-sm hover:bg-surface-2 max-md:h-11";
  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <div ref={ref} className={`relative shrink-0 ${open ? "z-20" : ""}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Opciones de «${name}»`}
        onClick={(e) => {
          // near the end of the list there is no room below
          const list = e.currentTarget.closest("nav")?.getBoundingClientRect();
          setUpwards(!!list && e.currentTarget.getBoundingClientRect().bottom + 150 > list.bottom);
          setOpen(!open);
        }}
        className={`mr-1 flex h-8 w-8 items-center justify-center rounded-md text-fg-muted hover:bg-surface-3 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 group-aria-[current]:opacity-100 max-md:h-11 max-md:w-11 max-md:opacity-100 ${
          open ? "bg-surface-3 opacity-100" : "opacity-0"
        }`}
      >
        <IconMore className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          className={`absolute right-1 w-44 rounded-lg border border-line bg-surface p-1 text-fg shadow-pop ${
            upwards ? "bottom-full mb-1" : "top-full mt-1"
          }`}
        >
          <button type="button" className={item} onClick={choose(onPin)}>
            <IconPin className="h-4 w-4 text-fg-muted" aria-hidden="true" />
            {pinned ? "Desanclar" : "Anclar"}
          </button>
          <button type="button" className={item} onClick={choose(onRename)}>
            <IconEdit className="h-4 w-4 text-fg-muted" aria-hidden="true" />
            Renombrar
          </button>
          <button type="button" className={`${item} text-danger`} onClick={choose(onDelete)}>
            <IconTrash className="h-4 w-4" aria-hidden="true" />
            Eliminar
          </button>
        </div>
      )}
    </div>
  );
}

function RenameInput({ title, onDone }: { title: string; onDone: (title: string | null) => void }) {
  const [value, setValue] = useState(title);
  const done = useRef(false); // leaving the field also fires on Enter and Escape
  const finish = (result: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(result);
  };
  return (
    <input
      autoFocus
      aria-label="Nuevo título"
      value={value}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(value);
        if (e.key === "Escape") finish(null);
      }}
      className="field-input m-1 h-9 min-h-0 min-w-0 flex-1"
    />
  );
}

export function ConversationList({ onClose }: { onClose: () => void }) {
  const conversations = useConversationStore((s) => s.conversations);
  const listStatus = useConversationStore((s) => s.listStatus);
  const activeId = useConversationStore((s) => s.activeConversationId);
  const turns = useConversationStore((s) => s.turns);
  const { loadConversations, selectConversation, startNewConversation, renameConversation, deleteConversation, togglePinConversation } =
    useConversationStore.getState();

  const [filter, setFilter] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ConversationSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const groups = groupConversations(conversations.filter((c) => matchesSearch(c, filter)));

  async function confirmDelete() {
    if (!pendingDelete) return;
    setIsDeleting(true);
    try {
      await deleteConversation(pendingDelete.id);
      toast("Conversación eliminada.");
    } catch (err) {
      report(err, "No se pudo eliminar.");
    } finally {
      setIsDeleting(false);
      setPendingDelete(null);
    }
  }

  function row(c: ConversationSummary) {
    const label = conversationLabel(c.title);
    // without a name or a period of its own, the date is what tells one from another
    const detail = label.detail ?? (c.title ? null : formatDateTime(c.created_at));
    const active = c.id === activeId;
    return (
      <li
        key={c.id}
        aria-current={active ? "true" : undefined}
        className={`group flex items-center rounded-lg ${active ? "bg-surface-2" : "hover:bg-surface-2"}`}
      >
        {editingId === c.id ? (
          <RenameInput
            title={c.title ?? ""}
            onDone={(title) => {
              setEditingId(null);
              if (title !== null && title.trim() !== (c.title ?? "")) {
                renameConversation(c.id, title).catch((err) => report(err, "No se pudo renombrar."));
              }
            }}
          />
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                selectConversation(c.id).catch(() => {}); // the conversation itself says it, with a retry
                onClose();
              }}
              title={`${c.title || "Conversación sin título"}\n${formatDateTime(c.created_at)}`}
              className="min-w-0 flex-1 rounded-lg px-3 py-2 text-left max-md:py-2.5"
            >
              <span className={`text-sm text-fg ${detail ? "block truncate" : "line-clamp-2"} ${active ? "font-semibold" : "font-medium"}`}>
                {label.name}
              </span>
              {detail && <span className="block truncate text-[13px] text-fg-muted">{detail}</span>}
            </button>
            {turns[c.id] && (
              <span className="mx-1 shrink-0" role="img" aria-label="Respondiendo">
                <Spinner className="h-4 w-4 text-primary" />
              </span>
            )}
            <RowMenu
              name={label.name}
              pinned={c.is_pinned}
              onPin={() => togglePinConversation(c.id).catch((err) => report(err, "No se pudo anclar."))}
              onRename={() => setEditingId(c.id)}
              onDelete={() => setPendingDelete(c)}
            />
          </>
        )}
      </li>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 px-4 pb-2 pt-4">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate pl-2 text-xl font-semibold tracking-tight text-fg">
            <span className="md:hidden">Conversaciones</span>
            <span className="max-md:hidden">Asistente</span>
          </h2>
          <Button
            variant="secondary"
            onClick={() => {
              startNewConversation();
              onClose();
            }}
            icon={<IconPlus className="h-4 w-4" aria-hidden="true" />}
            aria-label="Nueva conversación"
          >
            Nueva
          </Button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Volver a la conversación"
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-2 md:hidden"
          >
            <IconX className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {conversations.length > 0 && (
          <label className="relative block">
            <span className="sr-only">Buscar conversaciones</span>
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Buscar"
              className="field-input h-10 min-h-0 pl-9"
            />
          </label>
        )}
      </div>
      <nav aria-label="Conversaciones" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {listStatus === "error" ? (
          <div className="px-3 py-6 text-center text-sm text-fg-muted">
            <p>No se pudieron cargar las conversaciones.</p>
            <Button size="sm" variant="secondary" className="mt-3" onClick={() => loadConversations().catch(() => {})}>
              Reintentar
            </Button>
          </div>
        ) : groups.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-fg-muted">
            {listStatus === "loading"
              ? "Cargando…"
              : conversations.length === 0
                ? "Aquí quedarán tus conversaciones."
                : `Nada coincide con «${filter.trim()}».`}
          </p>
        ) : (
          groups.map(({ label, items }) => (
            <section key={label} aria-label={label} className="pt-3">
              <h3 className="px-3 pb-1 text-[13px] font-medium text-fg-muted">{label}</h3>
              <ul className="space-y-0.5">{items.map(row)}</ul>
            </section>
          ))
        )}
      </nav>

      {pendingDelete && (
        <Modal
          title="¿Eliminar la conversación?"
          description={`«${pendingDelete.title || "Conversación sin título"}» y sus informes asociados se eliminarán. Esta acción no se puede deshacer.`}
          onClose={() => !isDeleting && setPendingDelete(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setPendingDelete(null)} disabled={isDeleting}>
                Cancelar
              </Button>
              <Button variant="danger" onClick={confirmDelete} loading={isDeleting}>
                Eliminar
              </Button>
            </>
          }
        >
          <p className="text-sm text-fg-muted">La eliminación queda registrada en la auditoría.</p>
        </Modal>
      )}
    </div>
  );
}
