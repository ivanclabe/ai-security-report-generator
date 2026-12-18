import { useEffect, useState } from "react";
import { ChatWindow } from "../components/ChatWindow";
import { ConversationList } from "../components/ConversationList";
import { useConversationStore } from "../store/useConversationStore";

export function AssistantPage() {
  const loadConversations = useConversationStore((s) => s.loadConversations);
  const [showList, setShowList] = useState(false); // on a phone, one or the other

  useEffect(() => {
    loadConversations().catch(() => {}); // the list says it, with a retry
  }, [loadConversations]);

  return (
    <div className="flex h-full">
      <h1 className="sr-only">Asistente</h1>
      <aside
        className={`${showList ? "flex" : "hidden"} w-full shrink-0 flex-col border-r border-line md:flex md:w-[17.5rem]`}
        aria-label="Historial de conversaciones"
      >
        <ConversationList onClose={() => setShowList(false)} />
      </aside>
      <section className={`${showList ? "hidden" : "flex"} min-w-0 flex-1 flex-col md:flex`} aria-label="Conversación">
        <ChatWindow onShowList={() => setShowList(true)} />
      </section>
    </div>
  );
}
