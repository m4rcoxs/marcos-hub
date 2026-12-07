import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { useChat } from "../../stores/chatStore";
import { useUI } from "../../stores/uiStore";
import { ArrowUp, CheckIcon, SparkleIcon, XIcon } from "../icons";

const SUGGESTIONS = ["¿Qué tengo hoy?", "Añade a tareas comprar cartón pluma", "Añade estudiar física para mañana"];
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function ChatBar() {
  const { turns, pending, expanded, setExpanded, send, reset, open, setOpen, setTyping } = useChat();
  const sidebarOpen = useUI((s) => s.sidebarOpen);
  const [input, setInput] = useState("");
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboard();
  // Escribiendo con el teclado de la pantalla (iPhone, iPad): la barra sube
  // justo encima del teclado y la conversación ocupa lo que queda a la vista.
  // Solo con el foco aquí: si se escribe en otro campo, no se mueve. En el
  // móvil siempre que haya foco, aunque la cuenta salga negativa: el iPhone
  // a veces desplaza la página más de lo que tapa el teclado, y entonces lo
  // fijo abajo (la barra de pestañas) quedaba flotando por encima de él.
  const mobile = useMobile();
  const lifted = focused && (mobile || keyboard.inset > 60);
  useEffect(() => setTyping(focused && mobile), [focused, mobile, setTyping]);

  // ⌘K / Ctrl+K enfoca la barra desde cualquier sitio. Esc la pliega.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        if (turns.length) setExpanded(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [turns.length, setExpanded]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, expanded]);

  const submit = (text = input) => {
    if (!text.trim() || pending) return;
    send(text);
    setInput("");
  };

  const showPanel = expanded && turns.length > 0;
  // En el móvil se pliega del todo (vuelve a ser el botón "IA" de abajo).
  const close = () => {
    setExpanded(false);
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <>
    {/* Móvil: con el asistente abierto, la página se atenúa y tocarla lo cierra. */}
    <div
      onClick={close}
      className={cn(
        "fixed inset-0 z-[25] bg-black/30 transition-opacity duration-300 md:hidden",
        open ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    />
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition-[left,opacity,translate] duration-300",
        // Móvil: encima de la barra de pestañas, y solo si se ha tocado "IA".
        "max-md:bottom-[calc(var(--tab-top)+0.5rem)] max-md:pb-0",
        lifted && "!pb-2",
        !open && "max-md:translate-y-3 max-md:opacity-0 max-md:[&_*]:!pointer-events-none",
        sidebarOpen && "lg:left-72",
      )}
      style={lifted ? { bottom: Math.max(keyboard.inset, -keyboard.height) } : undefined}
    >
      {/* Degradado para que el contenido se funda bajo la barra */}
      {/* Fondo opaco hasta el borde superior de la barra y fundido solo por
          encima: así el contenido no se transparenta ni asoma por debajo.
          En el móvil lo pone la barra de pestañas. */}
      <div className="absolute inset-x-0 bottom-0 h-[calc(max(1rem,env(safe-area-inset-bottom))+5.75rem)] bg-linear-to-t from-bg from-[72%] to-transparent max-md:hidden" />
      {/* Safari de iOS 26 rellena lo que hay bajo su barra flotante con el
          color del elemento fijo que encuentra junto al borde de abajo, pero
          atraviesa lo que lleva `pointer-events: none` (toda esta barra): sin
          esta franja que sí recibe toques y tiene color liso, se veía la
          página por debajo. Sigue hacia abajo por si Safari mira más allá. */}
      <div className="pointer-events-auto absolute inset-x-0 -bottom-[100vh] h-[calc(100vh+max(1rem,env(safe-area-inset-bottom)))] bg-bg max-md:hidden" />

      <div className="pointer-events-auto relative mx-auto max-w-2xl">
        <AnimatePresence>
          {showPanel && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.16 }}
              className="material mb-2 overflow-hidden rounded-3xl border border-line shadow-xl shadow-black/10 max-md:bg-surface"
            >
              <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <span className="text-[15px] font-semibold text-ink">Asistente</span>
                <div className="flex items-center gap-4 text-[15px] text-accent">
                  <button onClick={reset} className="active:opacity-60">Nueva</button>
                  <button onClick={close} aria-label="Plegar" className="text-muted active:opacity-60">
                    <XIcon width={18} height={18} />
                  </button>
                </div>
              </div>

              <div
                ref={logRef}
                className="max-h-[45dvh] space-y-3 overflow-y-auto px-4 py-4"
                // Con el teclado: lo que queda entre el borde de arriba y la barra.
                style={lifted ? { maxHeight: Math.max(120, keyboard.height - 150) } : undefined}
              >
                {turns.map((turn) =>
                  turn.role === "user" ? (
                    <p
                      key={turn.id}
                      className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-[20px] bg-accent px-3.5 py-2 text-[15px] leading-snug text-white"
                    >
                      {turn.content}
                    </p>
                  ) : (
                    <div key={turn.id} className="space-y-1.5">
                      {turn.steps.map((step, i) => (
                        <div key={i} className="flex items-center gap-2 text-[13px] text-muted">
                          {step.ok ? (
                            <CheckIcon width={12} height={12} className="text-accent" />
                          ) : (
                            <XIcon width={12} height={12} className="text-danger" />
                          )}
                          {step.label}
                        </div>
                      ))}
                      {turn.content ? (
                        <p
                          className={cn(
                            "w-fit max-w-[85%] whitespace-pre-wrap rounded-[20px] bg-fill px-3.5 py-2 text-[15px] leading-snug",
                            turn.error ? "text-danger" : "text-ink",
                          )}
                        >
                          {turn.content}
                        </p>
                      ) : (
                        pending && <Thinking />
                      )}
                    </div>
                  ),
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {focused && turns.length === 0 && !input && (
          <div className="mb-2 flex flex-wrap justify-center gap-1.5">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onMouseDown={(e) => e.preventDefault()} // no quitar el foco a la barra
                onClick={() => submit(s)}
                className="material rounded-full border border-line px-3.5 py-1.5 text-[13px] text-accent transition active:opacity-60 max-md:bg-surface"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex items-center gap-2.5 rounded-full border border-line bg-surface py-2 pl-4 pr-2 shadow-lg shadow-black/[0.08] transition focus-within:border-accent/50"
        >
          <SparkleIcon className={cn("shrink-0 text-accent", pending && "animate-pulse")} />
          <input
            ref={inputRef}
            id="chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onFocus={() => {
              setFocused(true);
              if (turns.length) setExpanded(true);
            }}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
            }}
            placeholder="Pídele algo a tu asistente…"
            className="h-8 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted"
          />
          {input ? (
            <button
              type="submit"
              disabled={pending}
              aria-label="Enviar"
              className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-white transition active:opacity-60 disabled:opacity-40"
            >
              <ArrowUp width={16} height={16} strokeWidth={2.4} />
            </button>
          ) : (
            <kbd className="hidden pr-2 font-sans text-[12px] text-faint sm:block">{isMac ? "⌘K" : "Ctrl K"}</kbd>
          )}
        </form>
      </div>
    </div>
    </>
  );
}

/** Cuánto tapa el teclado de la pantalla por abajo y cuánto queda a la vista.
 *  El iPhone no encoge la página al sacar el teclado: lo fijo abajo se queda
 *  detrás de él. `visualViewport` dice la parte que se ve de verdad. */
function useKeyboard() {
  const [state, setState] = useState({ inset: 0, height: 0 });
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      // `inset` puede salir negativo (página desplazada de más). Fuera del
      // móvil, menos de 60 px son barras del navegador, no el teclado.
      setState({ inset, height: vv.height });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return state;
}

/** Por debajo de 768 px, donde está la barra de pestañas. */
function useMobile() {
  const [mobile, setMobile] = useState(() => matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const mq = matchMedia("(max-width: 767px)");
    const onChange = () => setMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return mobile;
}

function Thinking() {
  return (
    <div className="flex gap-1 py-1">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="size-1.5 rounded-full bg-faint"
          animate={{ opacity: [0.3, 1, 0.3] }}
          transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
    </div>
  );
}
