import { AnimatePresence } from "motion/react";
import { AreaIcon } from "../Menu/Menu";
import { useRef, useState, type ReactNode } from "react";
import { usePreferences } from "../../hooks/usePreferences";
import { cn } from "../../lib/cn";
import { useChat } from "../../stores/chatStore";
import { anchorOf, useUI, type Anchor, type View } from "../../stores/uiStore";
import GlassSurface, { GlassLens } from "../GlassSurface/GlassSurface";
import { CheckIcon, HomeIcon } from "../icons";
import { Popover } from "../Popover";
import { allTabs, normalizeTabs, type Tab, type TabId } from "./tabs";

interface Item {
  id: TabId | "dashboard";
  label: string;
  icon: ReactNode;
  action: (el: HTMLElement) => void;
}

/** Icono y nombre de una pestaña: en la barra y, en el color de la app, en
 *  la copia que se ve dentro de la burbuja. */
function Face({ item }: { item: Item }) {
  return (
    <>
      <span className="[&>svg]:size-6">{item.icon}</span>
      <span className="max-w-full truncate px-1 text-[10px] font-medium leading-tight">{item.label}</span>
    </>
  );
}
const SLOT = "flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full";

/** Barra de pestañas del móvil, de cristal líquido (GlassSurface): cuatro
 *  huecos que se eligen en Ajustes e Inicio siempre en el centro.
 *  "IA" abre el asistente encima de la barra; "Más", el resto de secciones.
 *  La burbuja de la pestaña elegida (GlassLens) se desliza de una a otra y,
 *  como en iOS, se puede arrastrar con el dedo por la barra: al soltar, se
 *  abre la de debajo. App.tsx solo la monta por debajo de 768 px: en el iPad
 *  y el portátil sigue el menú lateral. */
export function TabBar() {
  const { view, setView } = useUI();
  const { open: chatOpen, setOpen: setChatOpen, turns, setExpanded, typing } = useChat();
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

  const items: Item[] = [
    ...slots.map((tab) => ({
      ...tab,
      action: (el: HTMLElement) => (tab.id === "more" ? setMore(more ? null : anchorOf(el)) : choose(tab)),
    })),
  ];
  items.splice(2, 0, { id: "dashboard", label: "Inicio", icon: <HomeIcon />, action: () => go("dashboard") });
  // "Más" abierto, o el asistente si no está en la barra: la burbuja, en "Más".
  const current = more ? -1 : items.findIndex((item) => selected(item.id));
  const active = current < 0 ? items.findIndex((item) => item.id === "more") : current;

  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  // Un toque lo atiende el clic del botón (el teclado y los lectores de
  // pantalla también); la burbuja solo abre algo si se soltó en otra pestaña.
  const pressed = useRef(-1);

  // Con el asistente o "Más" abiertos, la página se atenúa (la barra no).
  const dim = chatOpen || !!more;

  return (
    <>
    {/* Velo de "Más" (el del asistente lo pone ChatBar): solo se ve; tocar
        fuera ya lo cierra la capa del menú. */}
    <div
      aria-hidden
      className={cn(
        "pointer-events-none fixed inset-0 z-[25] bg-black/30 transition-opacity duration-300",
        more ? "opacity-100" : "opacity-0",
      )}
    />
    <nav
      aria-label="Secciones"
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 px-4 pb-[var(--tab-pad)] transition-[translate,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
        // Escribiendo al asistente se aparta: el teclado y la conversación
        // necesitan el sitio (y el iPhone la dejaba flotando sobre el teclado).
        typing && "pointer-events-none translate-y-[150%] opacity-0",
      )}
    >
      {/* La barra es de cristal: el contenido pasa por detrás.
          Solo en Safari (no en la app instalada) hace falta una franja lisa
          bajo ella: Safari de iOS 26 pinta bajo su barra flotante el color
          del elemento fijo que encuentra junto al borde (fijo, de lado a lado,
          color liso y que recibe toques); sin ella se veía la página. */}
      <div className="absolute inset-x-0 -bottom-[100vh] h-[calc(100vh+var(--tab-pad))] bg-bg [@media(display-mode:standalone)]:hidden" />
      {/* Con la página atenuada, esa franja se atenúa igual. */}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 -bottom-[100vh] h-[calc(100vh+var(--tab-pad))] bg-black/30 transition-opacity duration-300 [@media(display-mode:standalone)]:hidden",
          dim ? "opacity-100" : "opacity-0",
        )}
      />

      <GlassSurface
        width="100%"
        height={64}
        borderRadius={32}
        onPointerDown={(e) => {
          pressed.current = buttons.current.findIndex((b) => b?.contains(e.target as Node));
        }}
        className="mx-auto max-w-md touch-none text-ink select-none"
      >
        <div className="flex h-full w-full p-1">
          {items.map((item, i) => (
            <button
              key={item.id}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              onClick={(e) => item.action(e.currentTarget)}
              aria-current={selected(item.id) ? "page" : undefined}
              aria-expanded={item.id === "more" ? !!more : undefined}
              className={SLOT}
            >
              <Face item={item} />
            </button>
          ))}
        </div>
        <GlassLens
          value={active}
          vibrant
          onChange={(i) => i !== pressed.current && items[i].action(buttons.current[i]!)}
        >
          <div className="flex h-full w-full p-1 text-accent">
            {items.map((item) => (
              <span key={item.id} className={SLOT}>
                <Face item={item} />
              </span>
            ))}
          </div>
        </GlassLens>
      </GlassSurface>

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
                    {tab.id === "assistant" ? (
                      <span className="grid size-7 place-items-center text-accent [&>svg]:size-5">{tab.icon}</span>
                    ) : (
                      <AreaIcon view={tab.id as View} />
                    )}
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
    </>
  );
}
