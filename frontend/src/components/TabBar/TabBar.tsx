import { AnimatePresence } from "motion/react";
import { useState, type ReactNode } from "react";
import { usePreferences } from "../../hooks/usePreferences";
import { cn } from "../../lib/cn";
import { useChat } from "../../stores/chatStore";
import { anchorOf, useUI, type Anchor, type View } from "../../stores/uiStore";
import { CheckIcon, HomeIcon } from "../icons";
import { Popover } from "../Popover";
import { allTabs, normalizeTabs, type Tab, type TabId } from "./tabs";

/** Barra de pestañas del móvil (como la de WhatsApp en iOS, pero opaca):
 *  cuatro huecos que se eligen en Ajustes e Inicio siempre en el centro.
 *  "IA" abre el asistente encima de la barra; "Más", el resto de secciones.
 *  Solo por debajo de 768 px: en el iPad y el portátil sigue el menú lateral. */
export function TabBar() {
  const { view, setView } = useUI();
  const { open: chatOpen, setOpen: setChatOpen, turns, setExpanded } = useChat();
  const prefs = usePreferences().data;
  const tabs = allTabs(prefs?.menu_order ?? []);
  const byId = new Map(tabs.map((t) => [t.id, t]));
  const slots = normalizeTabs(prefs?.tab_bar).map((id) => byId.get(id)!);
  const [more, setMore] = useState<Anchor | null>(null);

  // Lo que no está en la barra va en "Más" (también la IA, si se quita).
  const rest = tabs.filter((t) => t.id !== "more" && !slots.some((s) => s.id === t.id));
  const inBar = (id: TabId) => slots.some((s) => s.id === id);

  const go = (target: View) => {
    setChatOpen(false);
    setView(target);
    window.scrollTo({ top: 0 });
  };
  const toggleChat = () => {
    if (chatOpen) return setChatOpen(false);
    setChatOpen(true);
    if (turns.length) setExpanded(true);
    // Sin conversación, directo a escribir. Tiene que ser en el mismo toque:
    // si no, el iPhone no saca el teclado.
    else document.getElementById("chat-input")?.focus();
  };
  const choose = (tab: Tab) => (tab.id === "assistant" ? toggleChat() : go(tab.id as View));

  const selected = (id: TabId | "dashboard") => {
    if (chatOpen) return id === "assistant";
    if (id === "more") return view !== "dashboard" && !inBar(view as TabId);
    return id === view;
  };

  const button = (tab: { id: TabId | "dashboard"; label: string; icon: ReactNode }, onClick: (el: HTMLElement) => void) => (
    <button
      key={tab.id}
      onClick={(e) => onClick(e.currentTarget)}
      aria-current={selected(tab.id) ? "page" : undefined}
      aria-expanded={tab.id === "more" ? !!more : undefined}
      className={cn(
        "flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full transition-colors active:opacity-60",
        selected(tab.id) ? "bg-fill text-accent" : "text-ink",
      )}
    >
      <span className="[&>svg]:size-6">{tab.icon}</span>
      <span className="max-w-full truncate px-1 text-[10px] font-medium leading-tight">{tab.label}</span>
    </button>
  );

  const slot = (tab: Tab) =>
    button(tab, (el) => (tab.id === "more" ? setMore(more ? null : anchorOf(el)) : choose(tab)));

  return (
    <nav
      aria-label="Secciones"
      className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[var(--tab-pad)] md:hidden"
    >
      {/* Fondo opaco detrás de la barra, con un fundido por encima para que el
          contenido no asome. Safari de iOS 26 pinta bajo su barra flotante el
          color del elemento fijo que encuentra junto al borde: esta franja
          (fija, de lado a lado, color liso y que recibe toques) le sirve. */}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 h-[calc(var(--tab-top)+1.5rem)] bg-linear-to-t from-bg from-60% to-transparent transition-opacity duration-300",
          chatOpen && "opacity-0",
        )}
      />
      <div className="absolute inset-x-0 -bottom-[100vh] h-[calc(100vh+var(--tab-pad)+2rem)] bg-bg" />
      {/* Con el asistente abierto (la página atenuada), el fundido se quita y
          esa franja se atenúa igual que el resto. */}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 -bottom-[100vh] h-[calc(100vh+var(--tab-pad)+2rem)] bg-black/30 transition-opacity duration-300",
          chatOpen ? "opacity-100" : "opacity-0",
        )}
      />

      <div className="relative mx-auto flex h-16 max-w-md items-stretch gap-0.5 rounded-full border border-line bg-surface p-1 shadow-[0_8px_30px_rgb(0_0_0/0.12)]">
        {slots.slice(0, 2).map(slot)}
        {button({ id: "dashboard", label: "Inicio", icon: <HomeIcon /> }, () => go("dashboard"))}
        {slots.slice(2).map(slot)}
      </div>

      <AnimatePresence>
        {more && (
          <Popover anchor={more} onClose={() => setMore(null)} label="Más secciones" width={250}>
            <div className="max-h-[60dvh] overflow-y-auto py-1">
              {rest.map((tab) => {
                const current = tab.id === "assistant" ? chatOpen : !chatOpen && view === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      setMore(null);
                      choose(tab);
                    }}
                    className="flex min-h-11 w-full items-center gap-3 px-4 text-left text-[17px] text-ink transition-colors active:bg-fill"
                  >
                    <span className="text-accent [&>svg]:size-5">{tab.icon}</span>
                    <span className="flex-1">{tab.name}</span>
                    {current && <CheckIcon width={16} height={16} className="text-accent" />}
                  </button>
                );
              })}
            </div>
          </Popover>
        )}
      </AnimatePresence>
    </nav>
  );
}
