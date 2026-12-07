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
import { AnimatePresence } from "motion/react";
import { useMemo } from "react";
import { subtaskSummary, subtasksOf, useAllTasks, useTaskActions } from "../../hooks/useTasks";
import type { Task } from "../../lib/types";
import { useConfirmDelete } from "../Popover";
import { SkeletonRows } from "../Splash";
import { AddTask } from "../TodoList/AddTask";
import { restrictToVerticalAxis } from "../TodoList/restrictToVerticalAxis";
import { TodoItem } from "../TodoList/TodoItem";
import { Subtasks, SubtaskToggle, useOpenTasks } from "./Subtasks";

/** Centro de tareas (lo dibujó Marcos en el iPad): las mismas tareas de la
 *  lista de Inicio (sin entregas), y cada una con sus subtareas, que se
 *  despliegan tocando su título o el "› 1 de 2" de debajo. Sin tarjeta:
 *  todo sobre el fondo de la página, como en su dibujo. Las tareas se ordenan igual que
 *  en Inicio (mantener pulsado); las subtareas, en el orden en que se apuntan.
 *  El kanban de antes es ahora el Tablero. */
export function TaskCenter() {
  const { data: all = [], isLoading } = useAllTasks();
  const actions = useTaskActions();
  const confirmDelete = useConfirmDelete();
  const tasks = useMemo(() => all.filter((t) => !t.due_date && t.parent_id == null && !t.archived), [all]);

  // Las tareas abiertas se recuerdan entre visitas.
  const open = useOpenTasks();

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
    <section>
      <AddTask plain onAdd={(task) => actions.add.mutate(task)} />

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
                  const isOpen = open.isOpen(task.id);
                  const summary = subtaskSummary(all, task.id);
                  return (
                    <TodoItem
                      key={task.id}
                      plain
                      task={task}
                      detail={
                        // Como en su dibujo: "› mostrar" bajo el título.
                        summary && <SubtaskToggle summary={summary} open={isOpen} onToggle={() => open.toggle(task.id)} />
                      }
                      onTitleClick={() => open.toggle(task.id)}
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
