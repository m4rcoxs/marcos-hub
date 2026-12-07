import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";
import { useTaskActions } from "../../hooks/useTasks";
import { cn } from "../../lib/cn";
import type { Task } from "../../lib/types";
import { CheckIcon, ChevronRight, XIcon } from "../icons";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";
import { PlusButton } from "../TodoList/AddTask";

/** Las subtareas, compartidas por el Centro de tareas y el Tablero: se
 *  despliegan con "› 1 de 2 subtareas" bajo el título de la tarea. */

const OPEN_KEY = "hub-open-tasks";
const readOpen = (): number[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

/** Las tareas desplegadas se recuerdan entre visitas (las mismas en el
 *  Centro de tareas y en el Tablero). */
export function useOpenTasks() {
  const [open, setOpen] = useState<number[]>(readOpen);
  const toggle = (id: number) =>
    setOpen((old) => {
      const next = old.includes(id) ? old.filter((v) => v !== id) : [...old, id];
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        /* almacenamiento no disponible */
      }
      return next;
    });
  return { isOpen: (id: number) => open.includes(id), toggle };
}

/** "› 1 de 2 subtareas" bajo el título: lo despliega o lo recoge. */
export function SubtaskToggle({ summary, open, onToggle }: { summary: string; open: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      // Que no empiece a arrastrar la tarea.
      onPointerDown={(e) => e.stopPropagation()}
      aria-expanded={open}
      className="mt-0.5 flex items-center gap-1 text-[13px] text-muted active:opacity-60"
    >
      <ChevronRight
        width={13}
        height={13}
        strokeWidth={2.4}
        className={cn("transition-transform duration-200 motion-reduce:transition-none", open && "rotate-90")}
      />
      {summary}
    </button>
  );
}

/** Las subtareas abiertas de una tarea, colgando bajo su título, y una
 *  línea para apuntar otra. `surface`: dentro de una tarjeta (Tablero). */
export function Subtasks({
  parent,
  subtasks,
  onDelete,
  surface,
}: {
  parent: Task;
  subtasks: Task[];
  onDelete: (sub: Task, from: Element) => void;
  surface?: boolean;
}) {
  const actions = useTaskActions();
  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ type: "spring", bounce: 0, duration: 0.3 }}
      className="overflow-hidden"
    >
      {/* Un hilo fino a la izquierda une las subtareas con su tarea. */}
      <ul className="relative mb-1 ml-[11px] border-l border-line pl-[22px]">
        <AnimatePresence initial={false}>
          {subtasks.map((sub) => (
            <SubtaskRow
              key={sub.id}
              sub={sub}
              surface={surface}
              onToggle={() => actions.checkSubtask.mutate({ sub, done: !sub.archived })}
              onRename={(title) => actions.rename.mutate({ id: sub.id, title })}
              onDelete={(from) => onDelete(sub, from)}
            />
          ))}
        </AnimatePresence>
        <li>
          <AddSubtask onAdd={(title) => actions.add.mutate({ title, parent_id: parent.id })} />
        </li>
      </ul>
    </motion.div>
  );
}

function SubtaskRow({
  sub,
  surface,
  onToggle,
  onRename,
  onDelete,
}: {
  sub: Task;
  surface?: boolean;
  onToggle: () => void;
  onRename: (title: string) => void;
  onDelete: (from: Element) => void;
}) {
  const done = sub.archived;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(sub.title);
  // Como las tareas: a la derecha, marcar; a la izquierda, borrar.
  const swipe = useSwipeActions<HTMLDivElement>({
    onRight: () => !done && onToggle(),
    onLeft: (row) => onDelete(row),
    disabled: editing,
  });

  const commit = () => {
    const title = draft.trim();
    setEditing(false);
    if (title && title !== sub.title) onRename(title);
    else setDraft(sub.title);
  };

  return (
    <motion.li
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.2 } }}
      transition={{ duration: 0.18 }}
      className="relative isolate overflow-hidden rounded-xl"
    >
      {swipe.touch && <SwipeBackdrop x={swipe.x} complete={!done} remove />}
      <motion.div
        ref={swipe.ref}
        style={{ x: swipe.x }}
        className={cn("group relative flex items-center gap-3 py-2 pl-1 pr-1", surface ? "bg-surface" : "bg-bg")}
      >
        <button
          onClick={onToggle}
          aria-label={done ? "Desmarcar subtarea" : "Completar subtarea"}
          className={cn(
            "grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] transition",
            done ? "border-accent bg-accent text-white" : "border-faint hover:border-accent",
          )}
        >
          {done && <CheckIcon width={12} height={12} strokeWidth={3} />}
        </button>
        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") {
                setDraft(sub.title);
                setEditing(false);
              }
            }}
            className={cn("min-w-0 flex-1 bg-transparent text-ink outline-none", surface ? "text-[15px]" : "text-[16px]")}
          />
        ) : (
          <span
            onDoubleClick={() => setEditing(true)}
            className={cn(
              "min-w-0 flex-1 select-none break-words transition-colors",
              surface ? "text-[15px]" : "text-[16px]",
              done ? "text-muted line-through decoration-faint" : "text-ink",
            )}
          >
            {sub.title}
          </span>
        )}
        <button
          onClick={(e) => onDelete(e.currentTarget)}
          aria-label="Eliminar subtarea"
          className="text-faint transition hover:text-danger focus:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
        >
          <XIcon width={15} height={15} />
        </button>
      </motion.div>
    </motion.li>
  );
}

/** "+ Añadir subtarea": al pulsar Intro (o el "+") se apunta y se queda
 *  listo para otra. */
function AddSubtask({ onAdd }: { onAdd: (title: string) => void }) {
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const title = value.trim();
        if (!title) return;
        onAdd(title);
        setValue("");
      }}
      className="flex items-center gap-3 pl-1"
    >
      <PlusButton input={input} has={!!value.trim()} small />
      <input
        ref={input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Añadir subtarea"
        enterKeyHint="done"
        className="w-full bg-transparent py-2 text-[15px] text-ink outline-none placeholder:text-muted"
      />
    </form>
  );
}
