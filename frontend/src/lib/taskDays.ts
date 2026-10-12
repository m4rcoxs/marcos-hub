import { isoDate } from "./dates";
import type { Task, TaskColor } from "./types";

/** Colores elegibles para una tarea (los valores están en index.css). El
 *  azul no está: es el de los eventos del calendario de Apple. */
export const TASK_COLORS: { value: TaskColor; label: string }[] = [
  { value: "orange", label: "Naranja" },
  { value: "green", label: "Verde" },
  { value: "purple", label: "Morado" },
  { value: "pink", label: "Rosa" },
  { value: "yellow", label: "Amarillo" },
];

/** Las entregas que caen en `day`. Solo las tareas con fecha de entrega se
 *  pintan en el calendario, y solo en el HUB: no se envían a iCloud. */
export function entregasOn(tasks: Task[], day: Date): Task[] {
  const iso = isoDate(day);
  return tasks.filter((task) => task.due_date === iso);
}
