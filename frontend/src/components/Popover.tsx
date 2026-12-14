import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { anchorOf, type Anchor } from "../stores/uiStore";

const MARGIN = 12;
const GAP = 8;

/** Menú emergente al estilo de los de iOS: sale de lo que has pulsado, sin
 *  oscurecer la pantalla, y se cierra al tocar fuera, con Escape o si la
 *  pantalla se mueve (va anclado a un punto). Móntalo dentro de un
 *  <AnimatePresence> para que también se anime al cerrarse. */
export function Popover({
  anchor,
  onClose,
  label,
  width = 272,
  role = "dialog",
  portal,
  children,
}: {
  anchor: Anchor;
  onClose: () => void;
  label: string;
  width?: number;
  role?: "dialog" | "alertdialog";
  /** Se pinta directamente en <body>: para abrirlo desde dentro de otro menú
   *  o de algo con `transform`, que descolocaría su posición fija. Lo pulsado
   *  dentro no llega a quien lo abrió (que no crea que se ha pulsado él). */
  portal?: boolean;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => setHeight(ref.current?.offsetHeight ?? 0), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, { passive: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose);
    };
  }, [onClose]);

  // Debajo de lo pulsado si cabe; si no, encima. Siempre dentro de la pantalla.
  const centerX = anchor.left + anchor.width / 2;
  const left = Math.min(Math.max(centerX - width / 2, MARGIN), window.innerWidth - width - MARGIN);
  const below = anchor.top + anchor.height + GAP;
  const fitsBelow = below + height <= window.innerHeight - MARGIN;
  const top = fitsBelow ? below : Math.max(anchor.top - GAP - height, MARGIN);
  // Crece desde el punto pulsado, y vuelve a él al cerrarse.
  const origin = `${centerX - left}px ${fitsBelow ? "0%" : "100%"}`;
  const hidden = reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.86 };

  const content = (
    <>
      {/* Capa invisible: tocar fuera cierra el menú */}
      <div className="fixed inset-0 z-[60]" onPointerDown={onClose} />
      <motion.div
        ref={ref}
        role={role}
        aria-label={label}
        initial={hidden}
        animate={{ opacity: 1, scale: 1 }}
        exit={hidden}
        transition={{ type: "spring", bounce: 0, duration: 0.26 }}
        style={{ left, top, width, transformOrigin: origin, visibility: height ? "visible" : "hidden" }}
        className="popover fixed z-[61] overflow-hidden rounded-2xl border border-line/80 bg-surface/85 shadow-[0_12px_44px_rgb(0_0_0/0.28)] backdrop-blur-2xl backdrop-saturate-150"
      >
        {children}
      </motion.div>
    </>
  );
  if (!portal) return content;
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return createPortal(
    <div onClick={stop} onPointerDown={stop} onKeyDown={stop}>
      {content}
    </div>,
    document.body,
  );
}

/** Confirmación antes de borrar algo, en vez de la ventana del navegador:
 *  una pregunta, "Eliminar" en rojo y "Cancelar", que es la opción por
 *  defecto (Intro o Escape no borran nada por accidente). */
export function ConfirmDelete({
  anchor,
  title,
  message,
  confirmLabel = "Eliminar",
  onConfirm,
  onClose,
}: {
  anchor: Anchor;
  title: string;
  message?: string;
  /** El botón rojo; "Eliminar" salvo que la acción sea otra ("Cerrar sesiones"). */
  confirmLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  // En el siguiente fotograma: el primero se pinta oculto mientras se mide.
  useEffect(() => {
    const frame = requestAnimationFrame(() => cancelRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);

  const button =
    "flex min-h-11 w-full items-center justify-center px-4 text-[17px] outline-none transition-colors active:bg-fill pointer-fine:hover:bg-fill/70 focus-visible:bg-fill/70";

  return (
    <Popover anchor={anchor} onClose={onClose} label={title} width={260} role="alertdialog">
      <div className="divide-y divide-line/80 text-center">
        <div className="px-4 py-3">
          <p className="text-[15px] font-semibold text-ink">{title}</p>
          {message && <p className="mt-0.5 text-[13px] text-muted">{message}</p>}
        </div>
        <button
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className={`${button} text-danger`}
        >
          {confirmLabel}
        </button>
        <button ref={cancelRef} onClick={onClose} className={`${button} font-semibold text-accent`}>
          Cancelar
        </button>
      </div>
    </Popover>
  );
}

interface DeleteRequest {
  title: string;
  message?: string;
  confirmLabel?: string;
  onConfirm: () => void;
}

/** La forma de pedir confirmación antes de borrar CUALQUIER cosa del HUB:
 *
 *    const confirmDelete = useConfirmDelete();
 *    <button onClick={(e) => confirmDelete.ask(e.currentTarget, { title, onConfirm })}>
 *    {confirmDelete.dialog}
 *
 *  El aviso sale de lo que se ha pulsado. Nada de confirm() del navegador. */
export function useConfirmDelete() {
  const [pending, setPending] = useState<(DeleteRequest & { anchor: Anchor }) | null>(null);
  return {
    ask: (from: Element, request: DeleteRequest) => setPending({ ...request, anchor: anchorOf(from) }),
    dialog: (
      <AnimatePresence>{pending && <ConfirmDelete {...pending} onClose={() => setPending(null)} />}</AnimatePresence>
    ),
  };
}
