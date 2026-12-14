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
import { AreaIcon } from "../Menu/Menu";
import { restrictToVerticalAxis } from "./restrictToVerticalAxis";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { AnimatePresence } from "motion/react";
import { useMemo } from "react";
import { subtaskSummary, useAllTasks, useTaskActions } from "../../hooks/useTasks";
import { useConfirmDelete } from "../Popover";
import { SkeletonRows } from "../Splash";
import { AddTask } from "./AddTask";
import { TodoItem } from "./TodoItem";

/** La lista del día a día: solo las tareas SIN fecha de entrega. Las
 *  entregas viven en el calendario y en "Próximos", y se gestionan desde allí.
 *  Las subtareas no salen (se ven en el Centro de tareas): solo cuántas lleva
 *  hechas cada tarea, en pequeño bajo su título. */
export function TodoList() {
  const { data: all = [], isLoading } = useAllTasks();
  const actions = useTaskActions();
  const confirmDelete = useConfirmDelete();
  const tasks = useMemo(() => all.filter((t) => !t.due_date && t.parent_id == null && !t.archived), [all]);

  const sensors = useSensors(
    // Con ratón, 5 px de margen: un clic normal no inicia un arrastre.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // En táctil, mantener pulsado para ordenar (como en iOS): así deslizar a
    // los lados queda libre para completar o borrar, y el scroll no mueve tareas.
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = tasks.findIndex((t) => t.id === active.id);
    const to = tasks.findIndex((t) => t.id === over.id);
    actions.move.mutate({ id: Number(active.id), ordered: arrayMove(tasks, from, to) });
  };

  return (
    <section className="section flex min-h-0 flex-col">
      <header className="mb-2 flex items-baseline justify-between">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold text-ink"><AreaIcon view="tasks" size="sm" />Tareas</h2>
        {tasks.length > 0 && <span className="text-[15px] font-semibold tabular-nums text-accent">{tasks.length}</span>}
      </header>

      <AddTask onAdd={(task) => actions.add.mutate(task)} />

      <div className="-mx-2 mt-2 min-h-0 overflow-y-auto px-2 lg:max-h-[calc(100dvh-30rem)] lg:min-h-40">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          modifiers={[restrictToVerticalAxis]}
        >
          <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            <ul>
              <AnimatePresence initial={false}>
                {tasks.map((task) => (
                  <TodoItem
                    key={task.id}
                    task={task}
                    detail={<SubtaskCount text={subtaskSummary(all, task.id)} />}
                    onComplete={() => actions.complete.mutate(task.id)}
                    onRename={(title) => actions.rename.mutate({ id: task.id, title })}
                    onDates={(dates) => actions.setDates.mutate({ id: task.id, ...dates })}
                    onDelete={(from) =>
                      confirmDelete.ask(from, {
                        title: `¿Eliminar «${task.title}»?`,
                        onConfirm: () => actions.remove.mutate(task.id),
                      })
                    }
                  />
                ))}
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

/** "1 de 2 subtareas", en pequeño bajo el título (nada si no tiene). */
export function SubtaskCount({ text }: { text: string | null }) {
  return text ? <span className="mt-0.5 block text-[13px] text-muted">{text}</span> : null;
}
