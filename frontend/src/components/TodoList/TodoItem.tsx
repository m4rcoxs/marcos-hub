import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import type { Task } from "../../lib/types";
import { CalendarIcon, CheckIcon, TrashIcon, XIcon } from "../icons";
import { DateChip } from "./DateChip";

interface Props {
  task: Task;
  onComplete: () => void;
  onRename: (title: string) => void;
  /** Cambia el día en que se hará (null = quitarlo). */
  onDates: (changes: { planned_date?: string | null }) => void;
  /** Pide borrarla; recibe el botón pulsado, del que sale el aviso. */
  onDelete: (from: Element) => void;
}

const COMPLETE_DELAY_MS = 380;
/** Cuánto hay que deslizar la tarea para que cuente (en píxeles). */
const SWIPE = 84;
/** Movimiento mínimo antes de decidir si el gesto es horizontal o vertical. */
const DECIDE = 10;
// Deslizar es cosa de pantallas táctiles; con ratón se arrastra para ordenar.
const isTouch = () => matchMedia("(pointer: coarse)").matches;

export function TodoItem({ task, onComplete, onRename, onDates, onDelete }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const [checking, setChecking] = useState(false);
  const [touch] = useState(isTouch);
  const reduceMotion = useReducedMotion();
  const rowRef = useRef<HTMLDivElement>(null);

  // Como en Recordatorios: a la derecha, completar (verde); a la izquierda,
  // borrar (rojo). El color asoma por detrás de la fila según se desliza.
  const x = useMotionValue(0);
  const completeOpacity = useTransform(x, [0, SWIPE * 0.5, SWIPE], [0, 0.6, 1]);
  const deleteOpacity = useTransform(x, [-SWIPE, -SWIPE * 0.5, 0], [1, 0.6, 0]);

  // Lo último de cada render, para los manejadores de toque (que se instalan una vez).
  const latest = useRef({ check: () => {}, onDelete, isDragging, editing, reduceMotion });

  // El deslizamiento se hace a mano con los eventos de toque, no con el
  // "drag" de Motion: este también se quedaba con el gesto vertical y
  // chocaba con mantener pulsado para ordenar (la fila se movía dos veces y
  // quedaba descolocada). Aquí solo cuenta si el gesto EMPIEZA en horizontal;
  // si empieza en vertical se deja pasar (scroll u ordenar).
  useEffect(() => {
    const row = rowRef.current;
    if (!touch || !row) return;
    let start: { x: number; y: number } | null = null;
    let swiping: boolean | null = null; // null = aún sin decidir

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || latest.current.editing) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      swiping = null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start || latest.current.isDragging) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (swiping === null) {
        if (Math.abs(dx) < DECIDE && Math.abs(dy) < DECIDE) return;
        swiping = Math.abs(dx) > Math.abs(dy);
      }
      if (!swiping) return;
      e.preventDefault(); // mientras se desliza, la página no hace scroll
      // Pasado el umbral cuesta más moverla, como en iOS.
      const limit = SWIPE * 1.4;
      x.set(Math.abs(dx) <= limit ? dx : Math.sign(dx) * (limit + (Math.abs(dx) - limit) * 0.2));
    };
    const onEnd = () => {
      if (swiping) {
        const dx = x.get();
        if (dx > SWIPE) latest.current.check();
        else if (dx < -SWIPE) latest.current.onDelete(row);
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

  const commitEdit = () => {
    const title = draft.trim();
    setEditing(false);
    if (title && title !== task.title) onRename(title);
    else setDraft(task.title);
  };

  const check = () => {
    if (checking) return;
    setChecking(true); // primero se tacha, luego desaparece
    setTimeout(onComplete, COMPLETE_DELAY_MS);
  };
  latest.current = { check, onDelete, isDragging, editing, reduceMotion };

  const plannedChip = (
    <DateChip
      compact
      label="Día en que la harás"
      icon={<CalendarIcon width={15} height={15} />}
      value={task.planned_date}
      onChange={(planned_date) => onDates({ planned_date })}
      className={task.planned_date ? "text-muted" : "text-faint"}
    />
  );

  return (
    // El <li> es lo que se arrastra, entero. La animación de entrada/salida
    // (que recorta el contenido mientras cambia de altura) va en una capa
    // interior: si el recorte estuviera fuera, taparía la fila al moverla.
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("relative rounded-xl", isDragging && "z-10 bg-surface shadow-lg ring-1 ring-line")}
    >
      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: "auto" }}
        exit={{ opacity: 0, height: 0, transition: { duration: 0.22 } }}
        transition={{ duration: 0.18 }}
        // isolate: sin él, Safari no recorta bien lo que se desplaza dentro.
        className="relative isolate overflow-hidden rounded-xl"
      >
        {touch && (
          <>
            <motion.div
              aria-hidden
              style={{ opacity: completeOpacity }}
              className="absolute inset-0 flex items-center rounded-xl bg-[#34c759] pl-4 text-white"
            >
              <CheckIcon width={20} height={20} strokeWidth={2.5} />
            </motion.div>
            <motion.div
              aria-hidden
              style={{ opacity: deleteOpacity }}
              className="absolute inset-0 flex items-center justify-end rounded-xl bg-danger pr-4 text-white"
            >
              <TrashIcon width={20} height={20} />
            </motion.div>
          </>
        )}
        <motion.div
          ref={rowRef}
          {...attributes}
          {...listeners}
          style={{ x }}
          className={cn(
            "group relative flex cursor-grab touch-manipulation items-center gap-3 bg-surface px-1 py-2.5 [-webkit-touch-callout:none] active:cursor-grabbing",
            // Al mantener pulsado, que iOS no se ponga a seleccionar texto.
            touch && !editing && "select-none",
          )}
        >
          <button
            onClick={check}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="Completar tarea"
            className={cn(
              "grid size-[22px] shrink-0 place-items-center rounded-full border-[1.5px] transition",
              checking ? "border-accent bg-accent text-white" : "border-faint hover:border-accent",
            )}
          >
            {checking && <CheckIcon width={13} height={13} strokeWidth={3} />}
          </button>

          {editing ? (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitEdit}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation(); // que el teclado no mueva la tarea
                if (e.key === "Enter") commitEdit();
                if (e.key === "Escape") {
                  setDraft(task.title);
                  setEditing(false);
                }
              }}
              className="flex-1 bg-transparent text-[15px] text-ink outline-none"
            />
          ) : (
            <div className="min-w-0 flex-1">
              <span
                onDoubleClick={() => setEditing(true)}
                className={cn(
                  "block select-none text-[15px] transition-colors",
                  checking ? "text-muted line-through" : "text-ink",
                )}
              >
                {task.title}
              </span>
              {/* El día ya puesto va bajo el título, para no estrecharlo */}
              {task.planned_date && <div className="mt-0.5 flex">{plannedChip}</div>}
            </div>
          )}

          {/* Sin día todavía: un icono discreto para ponerlo */}
          {!editing && !task.planned_date && plannedChip}

          <button
            onClick={(e) => onDelete(e.currentTarget)}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="Eliminar tarea"
            className="text-faint transition hover:text-danger focus:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
          >
            <XIcon width={16} height={16} />
          </button>
        </motion.div>
      </motion.div>
    </li>
  );
}
