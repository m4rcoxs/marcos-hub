import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { fmtShortDate, fmtWeekday } from "../lib/dates";
import type { Task, TaskColor } from "../lib/types";
import { showToast } from "../stores/toastStore";

const ACTIVE = ["tasks", "active"] as const;

/** "entregar práctica el lunes a las 23:59", "repasar tema 3 mañana": si lo
 *  escrito parece llevar un día o una hora, la IA lo entiende y lo apunta
 *  como entrega o para ese día (lo pidió Marcos). Si no, va directo, sin
 *  esperar a la IA. */
const DATED =
  /\b(hoy|mañana|pasado|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|semana|finde|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b|\bel (d[ií]a )?\d{1,2}\b|\b\d{1,2}[/:.]\d{1,2}\b|\ba las \d/i;
export const looksDated = (text: string) => DATED.test(text);
// Corto: el aviso es una píldora de una línea ("lun 21 dic").
const shortDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return `${fmtWeekday(d).toLowerCase()} ${fmtShortDate(d)}`;
};
const ARCHIVED = ["tasks", "archived"] as const;

/** El servidor manda las pendientes con sus subtareas (también las ya
 *  hechas, para el "1 de 2"). Casi todo (Inicio, Tablero, calendario) solo
 *  quiere las tareas principales: `useTasks`. El Centro de tareas, todo:
 *  `useAllTasks`. */
const mainOnly = (tasks: Task[]) => tasks.filter((t) => t.parent_id == null && !t.archived);
const listActive = () => api.listTasks(false);
export const useTasks = () => useQuery({ queryKey: ACTIVE, queryFn: listActive, select: mainOnly });
export const useAllTasks = () => useQuery({ queryKey: ACTIVE, queryFn: listActive });

/** Las subtareas de una tarea, en su orden. */
export const subtasksOf = (all: Task[], id: number) =>
  all.filter((t) => t.parent_id === id).sort((a, b) => a.position - b.position);

/** "1 de 2 subtareas" (o null si no tiene). */
export const subtaskSummary = (all: Task[], id: number) => {
  const subs = subtasksOf(all, id);
  if (subs.length === 0) return null;
  const done = subs.filter((t) => t.archived).length;
  return `${done} de ${subs.length} ${subs.length === 1 ? "subtarea" : "subtareas"}`;
};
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
    mutationKey: ["tasks", "add"],
    mutationFn: (task: {
      title: string;
      planned_date?: string | null;
      due_date?: string | null;
      color?: TaskColor;
      parent_id?: number | null;
    }) =>
      !task.planned_date && !task.due_date && task.parent_id == null && looksDated(task.title)
        ? api.quickTask(task.title)
        : api.createTask(task),
    onSuccess: (task, sent) => {
      // Lo que ha entendido la IA (una entrega no sale en la lista de Tareas).
      if (!sent.due_date && task.due_date)
        showToast(`Entrega: ${shortDay(task.due_date)}${task.due_time ? `, ${task.due_time}` : ""}`);
      else if (!sent.planned_date && task.planned_date) showToast(`Para el ${shortDay(task.planned_date)}`);
      qc.setQueryData<Task[]>(ACTIVE, (old = []) =>
        // Una subtarea nueva en una tarea ya hecha la vuelve a dejar pendiente.
        [task, ...old.filter((t) => t.id !== task.id)].map((t) =>
          t.id === task.parent_id ? { ...t, archived: false, completed_at: null } : t,
        ),
      );
    },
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
    // Con ella se van sus subtareas (el servidor también las completa).
    ...optimistic<number>((tasks, id) => tasks.filter((t) => t.id !== id && t.parent_id !== id)),
    onSuccess: (task) =>
      showToast(`${noun(task)} completada`, () => {
        api.updateTask(task.id, { completed: false }).finally(refresh);
      }),
  });

  // Borrar es definitivo en el servidor: deshacer la vuelve a crear igual,
  // en el mismo sitio de la lista (entre las mismas vecinas) y con sus
  // subtareas, también las que ya estaban hechas.
  const recreate = async (task: Task, prevId: number | null, nextId: number | null, subs: Task[] = []) => {
    const { title, notes, planned_date, due_date, color, parent_id } = task;
    const created = await api.createTask({ title, notes, planned_date, due_date, color, parent_id });
    if (task.in_progress) await api.updateTask(created.id, { in_progress: true }).catch(() => {});
    if (task.archived) await api.updateTask(created.id, { completed: true }).catch(() => {});
    if (prevId !== null || nextId !== null) await api.moveTask(created.id, prevId, nextId).catch(() => {});
    for (const sub of subs) await recreate({ ...sub, parent_id: created.id }, null, null);
    return created;
  };

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTask(id),
    onMutate: async (id: number) => {
      await qc.cancelQueries({ queryKey: ACTIVE });
      const previous = qc.getQueryData<Task[]>(ACTIVE) ?? [];
      const task = previous.find((t) => t.id === id);
      // Sus vecinas son las de su misma lista (tareas o subtareas de la misma tarea).
      const peers = previous
        .filter((t) => (t.parent_id ?? null) === (task?.parent_id ?? null) && (task?.parent_id != null || !t.archived))
        .sort((a, b) => a.position - b.position);
      const index = peers.findIndex((t) => t.id === id);
      qc.setQueryData<Task[]>(
        ACTIVE,
        previous.filter((t) => t.id !== id && t.parent_id !== id),
      );
      return {
        previous,
        task,
        subs: subtasksOf(previous, id),
        prevId: peers[index - 1]?.id ?? null,
        nextId: peers[index + 1]?.id ?? null,
      };
    },
    onError: (_e, _id, ctx) => {
      if (ctx?.previous) qc.setQueryData(ACTIVE, ctx.previous);
    },
    onSuccess: (_data, _id, ctx) => {
      const task = ctx?.task;
      if (!task) return;
      showToast(task.parent_id != null ? "Subtarea eliminada" : `${noun(task)} eliminada`, () => {
        recreate(task, ctx.prevId, ctx.nextId, ctx.subs).finally(refresh);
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

  // Marcar o desmarcar una subtarea: se queda en su sitio, tachada. Si era
  // la última que faltaba, el servidor completa la tarea entera (y se avisa,
  // con deshacer, porque desaparece de la lista).
  type CheckVars = { sub: Task; done: boolean };
  const checkSubtask = useMutation({
    mutationFn: ({ sub, done }: CheckVars) => api.updateTask(sub.id, { completed: done }),
    ...optimistic<CheckVars>((tasks, { sub, done }) => {
      const stamp = done ? new Date().toISOString().slice(0, -1) : null;
      const siblings = tasks.filter((t) => t.parent_id === sub.parent_id && t.id !== sub.id);
      const closes = done && siblings.every((t) => t.archived);
      return tasks.map((t) =>
        t.id === sub.id
          ? { ...t, archived: done, completed_at: stamp }
          : t.id === sub.parent_id && (closes || !done)
            ? { ...t, archived: done, completed_at: stamp }
            : t,
      );
    }),
    onSuccess: (_saved, { sub, done }) => {
      if (!done) return;
      const all = qc.getQueryData<Task[]>(ACTIVE) ?? [];
      const parent = all.find((t) => t.id === sub.parent_id);
      if (!parent?.archived) return;
      showToast(`«${parent.title}» completada`, () => {
        api.updateTask(sub.id, { completed: false }).finally(refresh);
      });
    },
  });

  return { add, rename, setDates, complete, remove, move, stage, checkSubtask };
}
