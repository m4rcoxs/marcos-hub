import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect } from "react";
import { cn } from "../lib/cn";
import { useToast } from "../stores/toastStore";
import { useUI } from "../stores/uiStore";

const VISIBLE_MS = 5000;

/** Cápsula flotante sobre la barra del asistente, como los avisos de iOS:
 *  aparece, deja unos segundos para deshacer y se va sola. */
export function ToastHost() {
  const { toast, dismiss } = useToast();
  const sidebarOpen = useUI((s) => s.sidebarOpen);
  const reduceMotion = useReducedMotion();

  // Cada aviso nuevo reinicia la cuenta atrás.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(dismiss, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);

  const hidden = reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 };

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4 transition-[left] duration-300",
        "bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.75rem)]",
        sidebarOpen && "lg:left-72",
      )}
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            initial={hidden}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={hidden}
            transition={{ type: "spring", bounce: 0, duration: 0.3 }}
            className="pointer-events-auto flex items-center gap-4 rounded-full border border-line/80 bg-surface/90 py-2 pl-5 pr-2 shadow-[0_8px_30px_rgb(0_0_0/0.22)] backdrop-blur-2xl backdrop-saturate-150"
          >
            <span className="text-[15px] font-medium text-ink">{toast.message}</span>
            {toast.undo ? (
              <button
                onClick={() => {
                  toast.undo?.();
                  dismiss();
                }}
                className="rounded-full px-3 py-1 text-[15px] font-semibold text-accent transition-colors active:bg-fill pointer-fine:hover:bg-fill/70"
              >
                Deshacer
              </button>
            ) : (
              <span className="w-1" />
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
