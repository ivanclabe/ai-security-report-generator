import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { activeKey, useConversationStore } from "../store/useConversationStore";
import { IconSend, IconStop } from "./icons";
import { LLMChip } from "./llm/LLMChip";

export interface ComposerHandle {
  /** Write a text in the box, with a part of it selected to type over it. */
  fill: (text: string, selected: string) => void;
}

/** The message box. It stays usable during a reply: the next message can be written meanwhile. */
export const Composer = forwardRef<ComposerHandle, { hasReport: boolean; onSent: () => void }>(function Composer(
  { hasReport, onSent },
  ref,
) {
  const key = useConversationStore(activeKey);
  const draft = useConversationStore((s) => s.drafts[activeKey(s)] ?? "");
  const isReplying = useConversationStore((s) => !!s.turns[activeKey(s)]);
  // its messages are not here yet: one sent now would be lost when they arrive
  const isOpening = useConversationStore((s) => activeKey(s) in s.openStatus);
  const { setDraft, sendUserMessage, stopReply } = useConversationStore.getState();
  const box = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    fill: (text, selected) => {
      setDraft(text);
      requestAnimationFrame(() => {
        const start = text.indexOf(selected);
        box.current?.focus();
        box.current?.setSelectionRange(start, start + selected.length);
      });
    },
  }));

  // as tall as its text, up to the CSS maximum
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, key]);

  // ready to type when opening a conversation; on a phone that would pop the keyboard up
  useLayoutEffect(() => {
    if (window.matchMedia?.("(pointer: fine)").matches) box.current?.focus();
  }, [key]);

  function submit() {
    const content = draft.trim();
    if (!content || isReplying || isOpening) return;
    setDraft("");
    onSent();
    sendUserMessage(content);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="rounded-xl border border-line-strong bg-surface transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20"
    >
      <textarea
        ref={box}
        value={draft}
        rows={1}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // Enter also accepts a suggestion of the input method (accents, Asian keyboards): not a send
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={hasReport ? "Pide un cambio o haz una pregunta" : "Describe el informe o haz una pregunta"}
        aria-label="Mensaje"
        enterKeyHint="send"
        className="block max-h-48 min-h-11 w-full resize-none overflow-y-auto bg-transparent px-4 pb-1 pt-3.5 text-sm leading-relaxed text-fg outline-none focus-visible:outline-none placeholder:text-fg-subtle max-md:text-base"
      />
      <div className="flex items-center justify-between gap-2 p-3 pt-1">
        <LLMChip disabled={isReplying} />
        {isReplying ? (
          <button
            type="button"
            onClick={stopReply}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-line-strong px-3.5 text-sm font-semibold text-fg hover:bg-surface-2"
          >
            <IconStop className="h-4 w-4" aria-hidden="true" />
            Detener
          </button>
        ) : (
          <button
            type="submit"
            disabled={!draft.trim() || isOpening}
            aria-label="Enviar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-fg transition-colors hover:bg-primary-hover disabled:opacity-40"
          >
            <IconSend className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </form>
  );
});
