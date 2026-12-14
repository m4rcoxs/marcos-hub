import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { AreaIcon } from "../Menu/Menu";
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { usePreferences } from "../../hooks/usePreferences";
import { cn } from "../../lib/cn";
import { useChat } from "../../stores/chatStore";
import { anchorOf, useUI, type Anchor, type View } from "../../stores/uiStore";
import { CheckIcon, HomeIcon } from "../icons";
import { Popover } from "../Popover";
import { allTabs, normalizeTabs, type Tab, type TabId } from "./tabs";

const PAD = 4; // hueco entre el borde de la barra y los botones (p-1)
const SPRING = { type: "spring", bounce: 0, duration: 0.38 } as const;

interface Item {
  id: TabId | "dashboard";
  label: string;
  icon: ReactNode;
  action: (el: HTMLElement) => void;
}

/** Barra de pestañas del móvil (como la de WhatsApp en iOS, pero opaca):
 *  cuatro huecos que se eligen en Ajustes e Inicio siempre en el centro.
 *  "IA" abre el asistente encima de la barra; "Más", el resto de secciones.
 *  La burbuja de la pestaña elegida se desliza de una a otra y, como en iOS,
 *  se puede arrastrar con el dedo por la barra: al soltar, se abre la de
 *  debajo. Solo por debajo de 768 px: en el iPad y el portátil sigue el menú
 *  lateral. */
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
  const active = items.findIndex((item) => selected(item.id));

  // La burbuja: su posición es un valor de Motion (sin repintar React a cada
  // píxel). Se mide el ancho de un hueco para colocarla.
  const barRef = useRef<HTMLDivElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [slotWidth, setSlotWidth] = useState(0);
  const x = useMotionValue(0);
  const reduceMotion = useReducedMotion();
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => setSlotWidth((bar.clientWidth - PAD * 2) / items.length);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [items.length]);

  // Arrastre por la barra: `hover` es el hueco bajo el dedo mientras se arrastra.
  const [hover, setHover] = useState<number | null>(null);
  const gesture = useRef<{ startX: number; dragging: boolean } | null>(null);
  const swallowClick = useRef(false);

  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!slotWidth || hover !== null || active < 0) return;
    const target = active * slotWidth;
    // La primera vez, sin animación: ya está donde toca.
    if (!placed.current || reduceMotion) {
      x.set(target);
      placed.current = true;
    } else animate(x, target, SPRING);
  }, [active, slotWidth, hover, reduceMotion, x]);

  const indexAt = (clientX: number) => {
    const left = barRef.current!.getBoundingClientRect().left + PAD;
    const pos = Math.min(Math.max(clientX - left - slotWidth / 2, 0), slotWidth * (items.length - 1));
    return { pos, index: Math.round(pos / slotWidth) };
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return; // con ratón, solo clics
    gesture.current = { startX: e.clientX, dragging: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g || !slotWidth) return;
    if (!g.dragging) {
      if (Math.abs(e.clientX - g.startX) < 8) return;
      g.dragging = true;
      barRef.current!.setPointerCapture(e.pointerId);
    }
    const { pos, index } = indexAt(e.clientX);
    x.set(pos);
    setHover(index);
  };
  const onPointerUp = (e: PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g?.dragging) return;
    // Lo de debajo del dedo se abre al soltar (dentro del mismo toque, para
    // que "IA" pueda sacar el teclado); el clic que viene detrás se ignora.
    const { index } = indexAt(e.clientX);
    swallowClick.current = true;
    setTimeout(() => (swallowClick.current = false), 0);
    setHover(null);
    const item = items[index];
    if (index === active && item.id !== "more" && item.id !== "assistant") animate(x, index * slotWidth, SPRING);
    else item.action(buttons.current[index]!);
  };
  const onPointerCancel = () => {
    gesture.current = null;
    setHover(null);
  };

  const highlighted = hover ?? active;
  // Con el asistente o "Más" abiertos, la página se atenúa (la barra no).
  const dim = chatOpen || !!more;

  return (
    <>
    {/* Velo de "Más" (el del asistente lo pone ChatBar): solo se ve; tocar
        fuera ya lo cierra la capa del menú. */}
    <div
      aria-hidden
      className={cn(
        "pointer-events-none fixed inset-0 z-[25] bg-black/30 transition-opacity duration-300 md:hidden",
        more ? "opacity-100" : "opacity-0",
      )}
    />
    <nav
      aria-label="Secciones"
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 px-4 pb-[var(--tab-pad)] transition-[translate,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] md:hidden",
        // Escribiendo al asistente se aparta: el teclado y la conversación
        // necesitan el sitio (y el iPhone la dejaba flotando sobre el teclado).
        typing && "pointer-events-none translate-y-[150%] opacity-0",
      )}
    >
      {/* La barra es de cristal: el contenido pasa por detrás, difuminado.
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

      <div
        ref={barRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClickCapture={(e) => {
          if (!swallowClick.current) return;
          e.stopPropagation();
          e.preventDefault();
        }}
        className="glass relative mx-auto flex h-16 max-w-md touch-none items-stretch rounded-full p-1 select-none"
      >
        {/* La burbuja, detrás de los botones. Al arrastrarla se hace lupa,
            como en iOS: crece, se sale de la barra y se vuelve de cristal. */}
        {slotWidth > 0 && active >= 0 && (
          <motion.div
            aria-hidden
            style={{ x, width: slotWidth }}
            animate={hover !== null ? { scaleX: 1.22, scaleY: 1.3 } : { scaleX: 1, scaleY: 1 }}
            transition={SPRING}
            className={cn(
              "absolute inset-y-1 left-1 rounded-full transition-[background-color,box-shadow] duration-200",
              hover !== null ? "glass-lens" : "bg-ink/[0.08] dark:bg-white/[0.12]",
            )}
          />
        )}
        {items.map((item, i) => (
          <button
            key={item.id}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            onClick={(e) => item.action(e.currentTarget)}
            aria-current={selected(item.id) ? "page" : undefined}
            aria-expanded={item.id === "more" ? !!more : undefined}
            className={cn(
              "relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full transition-colors duration-200",
              i === highlighted ? "text-accent" : "text-ink",
            )}
          >
            <span
              className={cn(
                "transition-transform duration-200 [&>svg]:size-6",
                hover === i && "scale-[1.18]",
              )}
            >
              {item.icon}
            </span>
            <span className="max-w-full truncate px-1 text-[10px] font-medium leading-tight">{item.label}</span>
          </button>
        ))}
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
