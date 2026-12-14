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
import { subtasksOf, subtaskSummary, useAllTasks, useTaskActions } from "../../hooks/useTasks";
import { Subtasks, SubtaskToggle, useOpenTasks } from "../TaskCenter/Subtasks";
import { useConfirmDelete } from "../Popover";
import { SkeletonRows } from "../Splash";
import { AddTask } from "./AddTask";
import { TodoItem } from "./TodoItem";

/** La lista del día a día: solo las tareas SIN fecha de entrega. Las
 *  entregas viven en el calendario y en "Próximos", y se gestionan desde allí.
 *  Como en el Centro de tareas, tocar el título despliega sus subtareas
 *  (y la línea para añadir otra); "› 1 de 2 subtareas" también. */
export function TodoList() {
  const { data: all = [], isLoading } = useAllTasks();
  const actions = useTaskActions();
  const confirmDelete = useConfirmDelete();
  const open = useOpenTasks();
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
                {tasks.map((task) => {
                  const isOpen = open.isOpen(task.id);
                  const summary = subtaskSummary(all, task.id);
                  return (
                  <TodoItem
                    key={task.id}
                    task={task}
                    detail={summary && <SubtaskToggle summary={summary} open={isOpen} onToggle={() => open.toggle(task.id)} />}
                    onTitleClick={() => open.toggle(task.id)}
                    onComplete={() => actions.complete.mutate(task.id)}
                    onRename={(title) => actions.rename.mutate({ id: task.id, title })}
                    onDates={(dates) => actions.setDates.mutate({ id: task.id, ...dates })}
                    onDelete={(from) =>
                      confirmDelete.ask(from, {
                        title: `¿Eliminar «${task.title}»?`,
                        message: subtasksOf(all, task.id).length ? "Se borrarán también sus subtareas." : undefined,
                        onConfirm: () => actions.remove.mutate(task.id),
                      })
                    }
                  >
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <Subtasks
                          key="subs"
                          surface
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
