import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { subtaskSummary, subtasksOf, useAllTasks, useTaskActions } from "../../hooks/useTasks";
import { cn } from "../../lib/cn";
import type { Task } from "../../lib/types";
import { CheckIcon, ChevronRight, XIcon } from "../icons";
import { useConfirmDelete } from "../Popover";
import { SkeletonRows } from "../Splash";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";
import { AddTask } from "../TodoList/AddTask";
import { restrictToVerticalAxis } from "../TodoList/restrictToVerticalAxis";
import { SubtaskCount } from "../TodoList/TodoList";
import { TodoItem } from "../TodoList/TodoItem";

const OPEN_KEY = "hub-open-tasks";
const readOpen = (): number[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

/** Centro de tareas (lo dibujó Marcos en el iPad): las mismas tareas de la
 *  lista de Inicio (sin entregas), y cada una con sus subtareas, que se
 *  despliegan tocando su título o la flecha. Las tareas se ordenan igual que
 *  en Inicio (mantener pulsado); las subtareas, en el orden en que se apuntan.
 *  El kanban de antes es ahora el Tablero. */
export function TaskCenter() {
  const { data: all = [], isLoading } = useAllTasks();
  const actions = useTaskActions();
  const confirmDelete = useConfirmDelete();
  const tasks = useMemo(() => all.filter((t) => !t.due_date && t.parent_id == null && !t.archived), [all]);

  // Las tareas abiertas se recuerdan entre visitas.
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

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = tasks.findIndex((t) => t.id === active.id);
    const to = tasks.findIndex((t) => t.id === over.id);
    actions.move.mutate({ id: Number(active.id), ordered: arrayMove(tasks, from, to) });
  };

  const askDelete = (task: Task, from: Element) =>
    confirmDelete.ask(from, {
      title: `¿Eliminar «${task.title}»?`,
      message: subtasksOf(all, task.id).length ? "Se borrarán también sus subtareas." : undefined,
      onConfirm: () => actions.remove.mutate(task.id),
    });

  return (
    <section className="card">
      <AddTask onAdd={(task) => actions.add.mutate(task)} />

      <div className="mt-2">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          modifiers={[restrictToVerticalAxis]}
        >
          <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            <ul>
              <AnimatePresence initial={false}>
                {tasks.map((task) => {
                  const isOpen = open.includes(task.id);
                  return (
                    <TodoItem
                      key={task.id}
                      task={task}
                      detail={<SubtaskCount text={subtaskSummary(all, task.id)} />}
                      onTitleClick={() => toggle(task.id)}
                      trailing={
                        <button
                          onClick={() => toggle(task.id)}
                          onPointerDown={(e) => e.stopPropagation()}
                          aria-label={isOpen ? "Ocultar subtareas" : "Ver subtareas"}
                          aria-expanded={isOpen}
                          className="grid size-7 shrink-0 place-items-center rounded-full text-faint transition hover:text-accent active:opacity-60"
                        >
                          <ChevronRight
                            width={16}
                            height={16}
                            className={cn("transition-transform duration-200 motion-reduce:transition-none", isOpen && "rotate-90")}
                          />
                        </button>
                      }
                      onComplete={() => actions.complete.mutate(task.id)}
                      onRename={(title) => actions.rename.mutate({ id: task.id, title })}
                      onDates={(dates) => actions.setDates.mutate({ id: task.id, ...dates })}
                      onDelete={(from) => askDelete(task, from)}
                    >
                      <AnimatePresence initial={false}>
                        {isOpen && (
                          <Subtasks
                            key="subs"
                            parent={task}
                            subtasks={subtasksOf(all, task.id)}
                            onDelete={(sub, from) =>
                              confirmDelete.ask(from, {
                                title: `¿Eliminar «${sub.title}»?`,
                                onConfirm: () => actions.remove.mutate(sub.id),
                              })
                            }
                          />
                        )}
                      </AnimatePresence>
                    </TodoItem>
                  );
                })}
              </AnimatePresence>
            </ul>
          </SortableContext>
        </DndContext>

        {isLoading && <SkeletonRows />}
        {!isLoading && tasks.length === 0 && <p className="py-8 text-center text-[15px] text-muted">Nada pendiente</p>}
      </div>

      {confirmDelete.dialog}
    </section>
  );
}

/** Las subtareas abiertas de una tarea, colgando bajo su título, y una
 *  línea para apuntar otra. */
function Subtasks({
  parent,
  subtasks,
  onDelete,
}: {
  parent: Task;
  subtasks: Task[];
  onDelete: (sub: Task, from: Element) => void;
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
      <ul className="relative ml-[11px] border-l border-line pb-1 pl-[22px]">
        <AnimatePresence initial={false}>
          {subtasks.map((sub) => (
            <SubtaskRow
              key={sub.id}
              sub={sub}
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
  onToggle,
  onRename,
  onDelete,
}: {
  sub: Task;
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
        className="group relative flex items-center gap-3 bg-surface py-2 pl-1 pr-1"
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
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none"
          />
        ) : (
          <span
            onDoubleClick={() => setEditing(true)}
            className={cn(
              "min-w-0 flex-1 select-none break-words text-[15px] transition-colors",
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

/** "+ Añadir subtarea": al pulsar Intro se apunta y se queda listo para otra. */
function AddSubtask({ onAdd }: { onAdd: (title: string) => void }) {
  const [value, setValue] = useState("");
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
      <span className="grid size-5 shrink-0 place-items-center text-xl font-light leading-none text-accent">+</span>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Añadir subtarea"
        enterKeyHint="done"
        className="w-full bg-transparent py-2 text-[15px] text-ink outline-none placeholder:text-muted"
      />
    </form>
  );
}
