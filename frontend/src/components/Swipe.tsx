import { animate, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { CheckIcon, TrashIcon } from "./icons";

/** Cuánto hay que deslizar una fila para que cuente (en píxeles). */
const SWIPE = 84;
/** Movimiento mínimo antes de decidir si el gesto es horizontal o vertical. */
export const DECIDE = 10;

// Deslizar es cosa de pantallas táctiles; en el ordenador están los botones.
export const isTouch = () => matchMedia("(pointer: coarse)").matches;

interface SwipeOptions {
  /** Al deslizar a la derecha (verde, completar). */
  onRight?: () => void;
  /** Al deslizar a la izquierda (rojo, borrar); recibe la fila, de la que sale el aviso. */
  onLeft?: (row: HTMLElement) => void;
  /** Mientras sea true no se desliza (p. ej. editando o arrastrando para ordenar). */
  disabled?: boolean;
}

/** Deslizar una fila a los lados, como en las listas de iOS. Se hace a mano
 *  con los eventos de toque, no con el "drag" de Motion: este también se
 *  quedaba con el gesto vertical y chocaba con mantener pulsado para ordenar
 *  (la fila se movía dos veces y quedaba descolocada). Solo cuenta si el
 *  gesto EMPIEZA en horizontal; si empieza en vertical se deja pasar.
 *
 *  Uso: el `ref` y `style={{ x }}` van en la fila (con fondo opaco), y
 *  <SwipeBackdrop> detrás, dentro de un contenedor `relative isolate overflow-hidden`. */
export function useSwipeActions<T extends HTMLElement>({ onRight, onLeft, disabled }: SwipeOptions) {
  const ref = useRef<T>(null);
  const x = useMotionValue(0);
  const reduceMotion = useReducedMotion();
  const [touch] = useState(isTouch);

  // Lo último de cada render, para los manejadores (que se instalan una vez).
  const latest = useRef({ onRight, onLeft, disabled, reduceMotion });
  latest.current = { onRight, onLeft, disabled, reduceMotion };

  useEffect(() => {
    const row = ref.current;
    if (!touch || !row) return;
    let start: { x: number; y: number } | null = null;
    let swiping: boolean | null = null; // null = aún sin decidir

    const onStart = (e: TouchEvent) => {
      // Dentro de un campo que se está editando, el dedo mueve el cursor.
      const editingField = e.target instanceof HTMLInputElement && e.target === document.activeElement;
      if (e.touches.length !== 1 || latest.current.disabled || editingField) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      swiping = null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start || latest.current.disabled) return;
      let dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (swiping === null) {
        if (Math.abs(dx) < DECIDE && Math.abs(dy) < DECIDE) return;
        swiping = Math.abs(dx) > Math.abs(dy);
      }
      if (!swiping) return;
      e.preventDefault(); // mientras se desliza, la página no hace scroll
      // Solo hacia los lados que tienen acción.
      if (!latest.current.onRight) dx = Math.min(dx, 0);
      if (!latest.current.onLeft) dx = Math.max(dx, 0);
      // Pasado el umbral cuesta más moverla, como en iOS.
      const limit = SWIPE * 1.4;
      x.set(Math.abs(dx) <= limit ? dx : Math.sign(dx) * (limit + (Math.abs(dx) - limit) * 0.2));
    };
    const onEnd = () => {
      if (swiping) {
        const dx = x.get();
        if (dx > SWIPE) latest.current.onRight?.();
        else if (dx < -SWIPE) latest.current.onLeft?.(row);
        animate(x, 0, latest.current.reduceMotion ? { duration: 0 } : { type: "spring", bounce: 0, duration: 0.35 });
      }
      start = null;
      swiping = null;
    };

    row.addEventListener("touchstart", onStart, { passive: true });
    row.addEventListener("touchmove", onMove, { passive: false });
    row.addEventListener("touchend", onEnd);
    row.addEventListener("touchcancel", onEnd);
    return () => {
      row.removeEventListener("touchstart", onStart);
      row.removeEventListener("touchmove", onMove);
      row.removeEventListener("touchend", onEnd);
      row.removeEventListener("touchcancel", onEnd);
    };
  }, [touch, x]);

  return { ref, x, touch };
}

/** Los colores que asoman por detrás de la fila según se desliza. */
export function SwipeBackdrop({
  x,
  complete,
  remove,
  className = "rounded-xl",
}: {
  x: MotionValue<number>;
  complete?: boolean;
  remove?: boolean;
  className?: string;
}) {
  const completeOpacity = useTransform(x, [0, SWIPE * 0.5, SWIPE], [0, 0.6, 1]);
  const deleteOpacity = useTransform(x, [-SWIPE, -SWIPE * 0.5, 0], [1, 0.6, 0]);
  return (
    <>
      {complete && (
        <motion.div
          aria-hidden
          style={{ opacity: completeOpacity }}
          className={`absolute inset-0 flex items-center bg-[#34c759] pl-4 text-white ${className}`}
        >
          <CheckIcon width={20} height={20} strokeWidth={2.5} />
        </motion.div>
      )}
      {remove && (
        <motion.div
          aria-hidden
          style={{ opacity: deleteOpacity }}
          className={`absolute inset-0 flex items-center justify-end bg-danger pr-4 text-white ${className}`}
        >
          <TrashIcon width={20} height={20} />
        </motion.div>
      )}
    </>
  );
}
