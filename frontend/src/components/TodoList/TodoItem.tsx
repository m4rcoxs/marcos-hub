import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { motion } from "motion/react";
import { useState } from "react";
import { cn } from "../../lib/cn";
import type { Task, TaskColor } from "../../lib/types";
import { CalendarIcon, CheckIcon, FlagIcon, XIcon } from "../icons";
import { ColorDots } from "./ColorDots";
import { DateChip } from "./DateChip";

interface Props {
  task: Task;
  /** false = la lista va ordenada por fecha y no se reordena a mano. */
  sortable?: boolean;
  onComplete: () => void;
  onRename: (title: string) => void;
  /** Cambia fechas (null = quitarla) o el color. */
  onDates: (changes: { planned_date?: string | null; due_date?: string | null; color?: TaskColor }) => void;
  onDelete: () => void;
}

const COMPLETE_DELAY_MS = 380;

export function TodoItem({ task, sortable = true, onComplete, onRename, onDates, onDelete }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: !sortable,
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const [checking, setChecking] = useState(false);
  const [pickingColor, setPickingColor] = useState(false);

  const isOverdue = task.due_date && new Date(`${task.due_date}T23:59:59`) < new Date();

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
      max={task.due_date}
      onChange={(planned_date) => onDates({ planned_date })}
      className={task.planned_date ? "text-muted" : "text-faint"}
    />
  );
  const dueChip = (
    <DateChip
      compact
      label={task.due_date ? "Fecha de entrega" : "Convertir en entrega: elegir fecha"}
      prefix="Entrega"
      icon={<FlagIcon width={15} height={15} />}
      value={task.due_date}
      min={task.planned_date}
      onChange={(due_date) => onDates({ due_date })}
      className={task.due_date ? (isOverdue ? "text-danger" : "font-medium text-[var(--tc)]") : "text-faint"}
    />
  );

  return (
    // Capa exterior: animación de entrada/salida. Capa interior: arrastre.
    <motion.li
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.22 } }}
      transition={{ duration: 0.18 }}
      className="overflow-hidden"
    >
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        {...attributes}
        {...listeners}
        className={cn(
          "group flex touch-manipulation items-center gap-3 rounded-xl px-1 py-2.5",
          sortable && "cursor-grab active:cursor-grabbing",
          isDragging && "relative z-10 bg-surface shadow-lg ring-1 ring-line",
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
            {/* Las fechas ya puestas van bajo el título, para no estrecharlo */}
            {(task.planned_date || task.due_date) && (
              <div data-task-color={task.color} className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                {task.planned_date && plannedChip}
                {task.due_date && dueChip}
                {task.due_date && (
                  <button
                    onClick={() => setPickingColor((p) => !p)}
                    onPointerDown={(e) => e.stopPropagation()}
                    aria-label="Cambiar color en el calendario"
                    aria-expanded={pickingColor}
                    className="size-3.5 rounded-full bg-[var(--tc-solid)] transition active:scale-90"
                  />
                )}
              </div>
            )}
            {pickingColor && task.due_date && (
              <div className="mt-2 pb-0.5">
                <ColorDots
                  value={task.color}
                  onChange={(color) => {
                    onDates({ color });
                    setPickingColor(false);
                  }}
                />
              </div>
            )}
          </div>
        )}

        {/* Las que faltan, como iconos discretos a la derecha */}
        {!editing && (!task.planned_date || !task.due_date) && (
          <span className="flex shrink-0 items-center gap-2.5">
            {!task.planned_date && plannedChip}
            {!task.due_date && dueChip}
          </span>
        )}

        <button
          onClick={onDelete}
          onPointerDown={(e) => e.stopPropagation()}
          aria-label="Eliminar tarea"
          className="text-faint transition hover:text-danger focus:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
        >
          <XIcon width={16} height={16} />
        </button>
      </div>
    </motion.li>
  );
}
