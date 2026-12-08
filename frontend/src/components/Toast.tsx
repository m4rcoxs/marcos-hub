import { AnimatePresence, motion, useReducedMotion, type PanInfo } from "motion/react";
import { useEffect, useState } from "react";
import { cn } from "../lib/cn";
import { useToast, type Toast } from "../stores/toastStore";
import { useUI } from "../stores/uiStore";
import { isTouch } from "./Swipe";

const VISIBLE_MS = 5000;
/** Cuánto hay que bajarlo (o con qué velocidad) para quitarlo. */
const DISMISS_PX = 36;
const DISMISS_VELOCITY = 400;

/** Cápsula flotante sobre la barra del asistente, como los avisos de iOS:
 *  aparece, deja unos segundos para deshacer y se va sola. Un círculo
 *  marca lo que le queda; en el móvil se quita deslizándola hacia abajo. */
export function ToastHost() {
  const { toast, dismiss } = useToast();
  const sidebarOpen = useUI((s) => s.sidebarOpen);
  // Si se ha quitado deslizando, sale hacia abajo en vez de encogerse.
  const [swiped, setSwiped] = useState(false);

  // Cada aviso nuevo reinicia la cuenta atrás.
  useEffect(() => {
    if (!toast) return;
    setSwiped(false);
    const timer = setTimeout(dismiss, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4 transition-[left] duration-300",
        "bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.75rem)]",
        sidebarOpen && "lg:left-72",
      )}
    >
      <AnimatePresence custom={swiped}>
        {toast && (
          <ToastPill
            // Siempre la misma cápsula: si llega otro aviso mientras se ve
            // (borrar dos cosas seguidas), se renueva en su sitio en vez de
            // salir una y entrar otra, que se veían las dos a la vez.
            key="toast"
            toast={toast}
            onUndo={() => {
              toast.undo?.();
              dismiss();
            }}
            onSwipeAway={() => {
              setSwiped(true);
              dismiss();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function ToastPill({ toast, onUndo, onSwipeAway }: { toast: Toast; onUndo: () => void; onSwipeAway: () => void }) {
  const reduceMotion = useReducedMotion();
  const [touch] = useState(isTouch);
  const hidden = reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 };

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > DISMISS_PX || info.velocity.y > DISMISS_VELOCITY) onSwipeAway();
  };

  return (
    <motion.div
      role="status"
      variants={{
        hidden,
        shown: { opacity: 1, y: 0, scale: 1 },
        // Al quitarlo deslizando sigue bajando hasta perderse de vista.
        gone: (swiped: boolean) => (swiped ? { opacity: 0, y: 120, transition: { duration: 0.2 } } : hidden),
      }}
      initial="hidden"
      animate="shown"
      exit="gone"
      transition={{ type: "spring", bounce: 0, duration: 0.3 }}
      drag={touch ? "y" : false}
      dragConstraints={{ top: 0, bottom: 0 }}
      // Hacia arriba apenas se mueve; hacia abajo sigue al dedo.
      dragElastic={{ top: 0.08, bottom: 1 }}
      onDragEnd={onDragEnd}
      className="pointer-events-auto flex touch-none items-center gap-3 rounded-full border border-line/80 bg-surface/90 py-2 pl-2.5 pr-2 shadow-[0_8px_30px_rgb(0_0_0/0.22)] backdrop-blur-2xl backdrop-saturate-150"
    >
      {/* La cuenta atrás vuelve a empezar con cada aviso. */}
      <Countdown key={toast.id} />
      <span className="relative">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={toast.id}
            className="block whitespace-nowrap text-[15px] font-medium text-ink"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ type: "spring", bounce: 0, duration: 0.25 }}
          >
            {toast.message}
          </motion.span>
        </AnimatePresence>
      </span>
      {toast.undo ? (
        <button
          onClick={onUndo}
          className="rounded-full px-3 py-1 text-[15px] font-semibold text-accent transition-colors active:bg-fill pointer-fine:hover:bg-fill/70"
        >
          Deshacer
        </button>
      ) : (
        <span className="w-1" />
      )}
    </motion.div>
  );
}

const R = 9.5;
const LENGTH = 2 * Math.PI * R;

/** Círculo que se va vaciando mientras queda tiempo, con los segundos dentro. */
function Countdown() {
  const [left, setLeft] = useState(VISIBLE_MS / 1000);

  useEffect(() => {
    const start = Date.now();
    const tick = setInterval(() => setLeft(Math.max(1, Math.ceil((VISIBLE_MS - (Date.now() - start)) / 1000))), 200);
    return () => clearInterval(tick);
  }, []);

  return (
    <span className="relative grid size-6 shrink-0 place-items-center" aria-hidden>
      <svg viewBox="0 0 24 24" className="absolute inset-0 size-full -rotate-90">
        <circle cx="12" cy="12" r={R} fill="none" strokeWidth="2" className="stroke-fill" />
        <motion.circle
          cx="12"
          cy="12"
          r={R}
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={LENGTH}
          className="stroke-accent"
          initial={{ strokeDashoffset: 0 }}
          animate={{ strokeDashoffset: LENGTH }}
          // Es información (cuánto queda), no adorno: corre también con
          // "reducir movimiento".
          transition={{ duration: VISIBLE_MS / 1000, ease: "linear" }}
        />
      </svg>
      <span className="text-[11px] font-semibold tabular-nums text-muted">{left}</span>
    </span>
  );
}
