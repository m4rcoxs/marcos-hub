import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Task, TaskColor } from "../lib/types";

const ACTIVE = ["tasks", "active"] as const;
const ARCHIVED = ["tasks", "archived"] as const;

export const useTasks = () => useQuery({ queryKey: ACTIVE, queryFn: () => api.listTasks(false) });
export const useArchivedTasks = () => useQuery({ queryKey: ARCHIVED, queryFn: () => api.listTasks(true) });

/** Mutaciones con actualización optimista: la UI cambia al instante y se
 *  revierte si el servidor falla. */
export function useTaskActions() {
  const qc = useQueryClient();

  const optimistic = <V,>(fn: (tasks: Task[], vars: V) => Task[]) => ({
    onMutate: async (vars: V) => {
      await qc.cancelQueries({ queryKey: ACTIVE });
      const previous = qc.getQueryData<Task[]>(ACTIVE);
      if (previous) qc.setQueryData<Task[]>(ACTIVE, fn(previous, vars));
      return { previous };
    },
    onError: (_e: unknown, _v: V, ctx?: { previous?: Task[] }) => {
      if (ctx?.previous) qc.setQueryData(ACTIVE, ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });

  // Sin optimismo: el id real lo da el servidor y la respuesta local es
  // inmediata; así la tarea no "parpadea" al cambiar de id provisional.
  const add = useMutation({
    mutationFn: (task: { title: string; planned_date?: string | null; due_date?: string | null; color?: TaskColor }) =>
      api.createTask(task),
    onSuccess: (task) => qc.setQueryData<Task[]>(ACTIVE, (old = []) => [task, ...old.filter((t) => t.id !== task.id)]),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });

  const rename = useMutation({
    mutationFn: ({ id, title }: { id: number; title: string }) => api.updateTask(id, { title }),
    ...optimistic<{ id: number; title: string }>((tasks, { id, title }) =>
      tasks.map((t) => (t.id === id ? { ...t, title } : t)),
    ),
  });

  type DateVars = { id: number; planned_date?: string | null; due_date?: string | null; color?: TaskColor };
  const setDates = useMutation({
    mutationFn: ({ id, ...dates }: DateVars) => api.updateTask(id, dates),
    ...optimistic<DateVars>((tasks, { id, ...dates }) => tasks.map((t) => (t.id === id ? { ...t, ...dates } : t))),
  });

  const complete = useMutation({
    mutationFn: (id: number) => api.updateTask(id, { completed: true }),
    ...optimistic<number>((tasks, id) => tasks.filter((t) => t.id !== id)),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTask(id),
    ...optimistic<number>((tasks, id) => tasks.filter((t) => t.id !== id)),
  });

  type MoveVars = { id: number; ordered: Task[] };
  const move = useMutation({
    mutationFn: ({ id, ordered }: MoveVars) => {
      const i = ordered.findIndex((t) => t.id === id);
      return api.moveTask(id, ordered[i - 1]?.id ?? null, ordered[i + 1]?.id ?? null);
    },
    // `ordered` es solo la lista que se ve (p. ej. las tareas sin entrega):
    // el resto se conserva detrás, sin tocar.
    ...optimistic<MoveVars>((tasks, { ordered }) => [
      ...ordered,
      ...tasks.filter((t) => !ordered.some((o) => o.id === t.id)),
    ]),
  });

  const restore = useMutation({
    mutationFn: (id: number) => api.updateTask(id, { completed: false }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });

  const removeArchived = useMutation({
    mutationFn: (id: number) => api.deleteTask(id),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });

  return { add, rename, setDates, complete, remove, move, restore, removeArchived };
}
