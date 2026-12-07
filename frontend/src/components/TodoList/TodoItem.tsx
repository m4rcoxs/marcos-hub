import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { cn } from "../../lib/cn";
import type { Task } from "../../lib/types";
import { CalendarIcon, CheckIcon, XIcon } from "../icons";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";
import { DateChip } from "./DateChip";

interface Props {
  task: Task;
  onComplete: () => void;
  onRename: (title: string) => void;
  /** Cambia el día en que se hará (null = quitarlo). */
  onDates: (changes: { planned_date?: string | null }) => void;
  /** Pide borrarla; recibe el botón pulsado, del que sale el aviso. */
  onDelete: (from: Element) => void;
  /** Una línea pequeña bajo el título (p. ej. "1 de 2 subtareas"). */
  detail?: ReactNode;
  /** Tocar el título (el Centro de tareas abre o cierra sus subtareas). */
  onTitleClick?: () => void;
  /** Algo más a la derecha, antes de borrar (la flecha de las subtareas). */
  trailing?: ReactNode;
  /** Lo que va debajo de la fila y se arrastra con ella (las subtareas). */
  children?: ReactNode;
  /** Sin tarjeta, sobre el fondo de la página y con la letra algo mayor
   *  (Centro de tareas, como lo dibujó Marcos). */
  plain?: boolean;
}

const COMPLETE_DELAY_MS = 380;

export function TodoItem({ task, onComplete, onRename, onDates, onDelete, detail, onTitleClick, trailing, children, plain }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const [checking, setChecking] = useState(false);
  // Como en Recordatorios: a la derecha, completar; a la izquierda, borrar.
  // Mantener pulsado (sin deslizar) sigue sirviendo para ordenar.
  const swipe = useSwipeActions<HTMLDivElement>({
    onRight: () => check(),
    onLeft: (row) => onDelete(row),
    disabled: editing || isDragging,
  });
  const touch = swipe.touch;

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
        {touch && <SwipeBackdrop x={swipe.x} complete remove />}
        <motion.div
          ref={swipe.ref}
          {...attributes}
          {...listeners}
          style={{ x: swipe.x }}
          className={cn(
            "group relative flex cursor-grab touch-manipulation items-center gap-3 px-1 [-webkit-touch-callout:none] active:cursor-grabbing",
            // Fondo opaco (del color de lo que hay detrás): al deslizar, tapa el rojo y el verde.
            plain ? "bg-bg py-3" : "bg-surface py-2.5",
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
                onClick={onTitleClick}
                onDoubleClick={() => setEditing(true)}
                className={cn(
                  "block select-none transition-colors",
                  plain ? "text-[17px] font-medium" : "text-[15px]",
                  checking ? "text-muted line-through" : "text-ink",
                  onTitleClick && "cursor-pointer",
                )}
              >
                {task.title}
              </span>
              {detail}
              {/* El día ya puesto va bajo el título, para no estrecharlo */}
              {(task.planned_date || task.in_progress) && (
                <div className="mt-0.5 flex items-center gap-2">
                  {/* Está en la columna "En progreso" del Centro de tareas */}
                  {task.in_progress && <span className="text-[13px] font-medium text-accent">En progreso</span>}
                  {task.planned_date && plannedChip}
                </div>
              )}
            </div>
          )}

          {/* Sin día todavía: un icono discreto para ponerlo */}
          {!editing && !task.planned_date && plannedChip}
          {!editing && trailing}

          <button
            onClick={(e) => onDelete(e.currentTarget)}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="Eliminar tarea"
            className="text-faint transition hover:text-danger focus:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
          >
            <XIcon width={16} height={16} />
          </button>
        </motion.div>
        {children}
      </motion.div>
    </li>
  );
}
