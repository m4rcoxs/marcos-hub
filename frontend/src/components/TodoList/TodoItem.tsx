import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { motion } from "motion/react";
import { useState } from "react";
import { cn } from "../../lib/cn";
import { addDays, fmtShortDate, sameDay } from "../../lib/dates";
import type { Task } from "../../lib/types";
import { CheckIcon, XIcon } from "../icons";

interface Props {
  task: Task;
  onComplete: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}

const COMPLETE_DELAY_MS = 380;

const fmtDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  const today = new Date();
  if (sameDay(d, today)) return "Hoy";
  if (sameDay(d, addDays(today, 1))) return "Mañana";
  return fmtShortDate(d);
};

export function TodoItem({ task, onComplete, onRename, onDelete }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const [checking, setChecking] = useState(false);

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
          "group flex cursor-grab touch-manipulation items-center gap-3 rounded-xl px-1 py-2.5 active:cursor-grabbing",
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
          <span
            onDoubleClick={() => setEditing(true)}
            className={cn(
              "flex-1 select-none text-[15px] transition-colors",
              checking ? "text-muted line-through" : "text-ink",
            )}
          >
            {task.title}
          </span>
        )}

        {!editing && (task.planned_date || task.due_date) && (
          <span className="shrink-0 text-right text-[13px] leading-tight tabular-nums">
            {task.planned_date && task.planned_date !== task.due_date && (
              <span className="block text-muted">{fmtDay(task.planned_date)}</span>
            )}
            {task.due_date && (
              <span className={cn("block", isOverdue ? "text-danger" : "text-muted")}>
                Entrega {fmtDay(task.due_date).toLowerCase()}
              </span>
            )}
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
