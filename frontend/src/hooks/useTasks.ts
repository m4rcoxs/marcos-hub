import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Task, TaskColor } from "../lib/types";
import { showToast } from "../stores/toastStore";

const ACTIVE = ["tasks", "active"] as const;
const ARCHIVED = ["tasks", "archived"] as const;

export const useTasks = () => useQuery({ queryKey: ACTIVE, queryFn: () => api.listTasks(false) });
export const useArchivedTasks = () => useQuery({ queryKey: ARCHIVED, queryFn: () => api.listTasks(true) });

/** Columna del Centro de tareas en la que está una tarea. */
export type Stage = "todo" | "doing" | "done";
export const stageOf = (task: Task): Stage => (task.completed_at ? "done" : task.in_progress ? "doing" : "todo");

/** Las entregas son tareas con fecha de entrega: el aviso las llama por su nombre. */
const noun = (task?: Task) => (task?.due_date ? "Entrega" : "Tarea");

/** Mutaciones con actualización optimista: la UI cambia al instante y se
 *  revierte si el servidor falla. Completar y borrar se pueden deshacer
 *  durante unos segundos desde el aviso que aparece abajo. */
export function useTaskActions() {
  const qc = useQueryClient();

  const optimistic = <V>(fn: (tasks: Task[], vars: V) => Task[]) => ({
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

  const refresh = () => qc.invalidateQueries({ queryKey: ["tasks"] });

  const complete = useMutation({
    mutationFn: (id: number) => api.updateTask(id, { completed: true }),
    ...optimistic<number>((tasks, id) => tasks.filter((t) => t.id !== id)),
    onSuccess: (task) =>
      showToast(`${noun(task)} completada`, () => {
        api.updateTask(task.id, { completed: false }).finally(refresh);
      }),
  });

  // Borrar es definitivo en el servidor: deshacer la vuelve a crear igual y
  // en el mismo sitio de la lista (entre las mismas vecinas).
  const recreate = async (task: Task, prevId: number | null, nextId: number | null) => {
    const { title, notes, planned_date, due_date, color } = task;
    const created = await api.createTask({ title, notes, planned_date, due_date, color });
    if (task.in_progress) await api.updateTask(created.id, { in_progress: true }).catch(() => {});
    if (prevId !== null || nextId !== null) await api.moveTask(created.id, prevId, nextId).catch(() => {});
    return created;
  };

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTask(id),
    onMutate: async (id: number) => {
      await qc.cancelQueries({ queryKey: ACTIVE });
      const previous = qc.getQueryData<Task[]>(ACTIVE) ?? [];
      const index = previous.findIndex((t) => t.id === id);
      qc.setQueryData<Task[]>(
        ACTIVE,
        previous.filter((t) => t.id !== id),
      );
      return {
        previous,
        task: previous[index],
        prevId: previous[index - 1]?.id ?? null,
        nextId: previous[index + 1]?.id ?? null,
      };
    },
    onError: (_e, _id, ctx) => {
      if (ctx?.previous) qc.setQueryData(ACTIVE, ctx.previous);
    },
    onSuccess: (_data, _id, ctx) => {
      const task = ctx?.task;
      if (!task) return;
      showToast(`${noun(task)} eliminada`, () => {
        recreate(task, ctx.prevId, ctx.nextId).finally(refresh);
      });
    },
    onSettled: refresh,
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
    onMutate: (id: number) => ({ task: qc.getQueryData<Task[]>(ARCHIVED)?.find((t) => t.id === id) }),
    onSuccess: (_data, _id, ctx) => {
      const task = ctx?.task;
      if (!task) return;
      // Vuelve al historial: se crea de nuevo y se marca como hecha.
      showToast(`${noun(task)} eliminada`, () => {
        recreate(task, null, null)
          .then((created) => api.updateTask(created.id, { completed: true }))
          .finally(refresh);
      });
    },
    onSettled: refresh,
  });

  // Centro de tareas: pasar una tarea de columna. "Hecho" = completarla (y
  // salir de Hecho = recuperarla). Cambia al instante en las dos listas.
  // Con prevId/nextId (al soltarla arrastrando) queda entre esas dos tareas.
  type StageVars = { task: Task; to: Stage; prevId?: number | null; nextId?: number | null };
  const stage = useMutation({
    mutationFn: async ({ task, to, prevId = null, nextId = null }: StageVars) => {
      const saved = await api.updateTask(
        task.id,
        to === "done" ? { completed: true } : { in_progress: to === "doing", ...(task.completed_at && { completed: false }) },
      );
      if (to === "done" || (prevId === null && nextId === null)) return saved;
      return api.moveTask(task.id, prevId, nextId);
    },
    onMutate: async ({ task, to, prevId = null, nextId = null }: StageVars) => {
      await qc.cancelQueries({ queryKey: ["tasks"] });
      const active = qc.getQueryData<Task[]>(ACTIVE);
      const archived = qc.getQueryData<Task[]>(ARCHIVED);
      const without = (list?: Task[]) => (list ?? []).filter((t) => t.id !== task.id);
      if (to === "done") {
        // Mismo formato que el servidor: UTC sin la "Z".
        const moved = { ...task, in_progress: false, archived: true, completed_at: new Date().toISOString().slice(0, -1) };
        qc.setQueryData<Task[]>(ACTIVE, without(active));
        qc.setQueryData<Task[]>(ARCHIVED, [moved, ...without(archived)]);
      } else {
        // Su sitio entre las vecinas, igual que lo calculará el servidor.
        const prev = active?.find((t) => t.id === prevId)?.position;
        const next = active?.find((t) => t.id === nextId)?.position;
        const position =
          prev !== undefined && next !== undefined
            ? (prev + next) / 2
            : prev !== undefined
              ? prev + 1
              : next !== undefined
                ? next - 1
                : task.position;
        const moved = { ...task, in_progress: to === "doing", archived: false, completed_at: null, position };
        qc.setQueryData<Task[]>(ARCHIVED, without(archived));
        qc.setQueryData<Task[]>(ACTIVE, [...without(active), moved].sort((a, b) => a.position - b.position));
      }
      return { active, archived };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.active) qc.setQueryData(ACTIVE, ctx.active);
      if (ctx?.archived) qc.setQueryData(ARCHIVED, ctx.archived);
    },
    onSuccess: (_saved, { task, to }) => {
      if (to !== "done") return;
      // Deshacer la devuelve a la columna de la que venía.
      showToast(`${noun(task)} completada`, () => {
        api.updateTask(task.id, { completed: false, in_progress: task.in_progress }).finally(refresh);
      });
    },
    onSettled: refresh,
  });

  return { add, rename, setDates, complete, remove, move, restore, removeArchived, stage };
}
