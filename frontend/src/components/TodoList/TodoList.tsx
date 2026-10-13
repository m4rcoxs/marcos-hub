import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "./restrictToVerticalAxis";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { AnimatePresence } from "motion/react";
import { useMemo } from "react";
import { useTaskActions, useTasks } from "../../hooks/useTasks";
import { cn } from "../../lib/cn";
import { useUI, type TaskTab } from "../../stores/uiStore";
import { SkeletonRows } from "../Splash";
import { AddTask } from "./AddTask";
import { TodoItem } from "./TodoItem";

const TABS: { value: TaskTab; label: string }[] = [
  { value: "tasks", label: "Tareas" },
  { value: "entregas", label: "Entregas" },
];

/** Dos listas en una tarjeta. "Tareas" es lo del día a día (sin fecha de
 *  entrega) y se ordena a mano; "Entregas" son las que tienen fecha límite,
 *  ordenadas por esa fecha, y son las que salen en el calendario. */
export function TodoList() {
  const { data: all = [], isLoading } = useTasks();
  const actions = useTaskActions();
  const { taskTab: tab, setTaskTab } = useUI();

  const lists = useMemo(
    () => ({
      tasks: all.filter((t) => !t.due_date),
      entregas: all.filter((t) => t.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!)),
    }),
    [all],
  );
  const tasks = lists[tab];
  const sortable = tab === "tasks";

  const sensors = useSensors(
    // 5 px de margen: un clic normal no inicia un arrastre.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!sortable || !over || active.id === over.id) return;
    const from = tasks.findIndex((t) => t.id === active.id);
    const to = tasks.findIndex((t) => t.id === over.id);
    actions.move.mutate({ id: Number(active.id), ordered: arrayMove(tasks, from, to) });
  };

  return (
    <section className="card flex min-h-0 flex-col">
      <header className="mb-3">
        <div className="flex rounded-[9px] bg-fill p-0.5 text-[13px] font-medium" role="tablist" aria-label="Qué mostrar">
          {TABS.map((t) => (
            <button
              key={t.value}
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setTaskTab(t.value)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-3 py-1.5 transition",
                tab === t.value ? "bg-surface text-ink shadow-sm dark:bg-faint" : "text-muted hover:text-ink",
              )}
            >
              {t.label}
              {lists[t.value].length > 0 && (
                <span className={cn("tabular-nums", tab === t.value ? "text-accent" : "text-muted")}>
                  {lists[t.value].length}
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      {/* key: al cambiar de pestaña el formulario empieza limpio */}
      <AddTask key={tab} kind={tab} onAdd={(task) => actions.add.mutate(task)} />

      <div className="-mx-2 mt-2 min-h-0 overflow-y-auto px-2 lg:max-h-[calc(100dvh-30rem)] lg:min-h-40">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis]}>
          <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            {/* key: al cambiar de pestaña la lista se sustituye de golpe, sin
                animar la salida de una y la entrada de la otra */}
            <ul key={tab}>
              <AnimatePresence initial={false}>
                {tasks.map((task) => (
                  <TodoItem
                    key={task.id}
                    task={task}
                    sortable={sortable}
                    onComplete={() => actions.complete.mutate(task.id)}
                    onRename={(title) => actions.rename.mutate({ id: task.id, title })}
                    onDates={(dates) => actions.setDates.mutate({ id: task.id, ...dates })}
                    onDelete={() => actions.remove.mutate(task.id)}
                  />
                ))}
              </AnimatePresence>
            </ul>
          </SortableContext>
        </DndContext>

        {isLoading && <SkeletonRows />}
        {!isLoading && tasks.length === 0 && (
          <p className="py-8 text-center text-[15px] text-muted">
            {tab === "tasks" ? "Nada pendiente" : "Ninguna entrega a la vista"}
          </p>
        )}
      </div>
    </section>
  );
}
