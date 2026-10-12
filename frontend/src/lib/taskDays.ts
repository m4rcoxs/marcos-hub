import { isoDate } from "./dates";
import type { Task } from "./types";

/** Una tarea colocada en un día del calendario: el día en que se piensa
 *  hacer ("plan") o el de su entrega ("due"). */
export interface DayTask {
  task: Task;
  kind: "plan" | "due";
}

/** Las tareas pendientes que caen en `day`. Solo viven en el HUB: no se
 *  envían al calendario de iCloud. */
export function tasksOn(tasks: Task[], day: Date): DayTask[] {
  const iso = isoDate(day);
  const out: DayTask[] = [];
  for (const task of tasks) {
    if (task.due_date === iso) out.push({ task, kind: "due" });
    else if (task.planned_date === iso) out.push({ task, kind: "plan" });
  }
  return out;
}

export const taskLabel = ({ task, kind }: DayTask) => (kind === "due" ? `Entrega: ${task.title}` : task.title);
