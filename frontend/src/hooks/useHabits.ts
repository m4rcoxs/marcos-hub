import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Habit, HabitWeek, NewHabit } from "../lib/types";
import { showToast } from "../stores/toastStore";

const MUTATION = ["habits", "change"] as const;
const key = (week: string) => ["habits", week] as const;

/** La semana que empieza el lunes `week` (YYYY-MM-DD). */
export const useHabits = (week: string) =>
  useQuery({ queryKey: key(week), queryFn: () => api.habits(week), placeholderData: (previous) => previous });

type Changes = Partial<Pick<Habit, "name" | "color" | "goal" | "ask">>;

/** Marcar días y la energía se ve al instante; cada respuesta trae la semana
 *  recalculada por el servidor (rachas incluidas). Si se toca varias veces
 *  seguidas, solo la última respuesta sustituye a lo que hay: una anterior
 *  que llegara tarde desharía en pantalla lo tocado después. */
export function useHabitActions(week: string) {
  const qc = useQueryClient();
  const settle = {
    mutationKey: MUTATION,
    onSuccess: (summary: HabitWeek) => {
      if (qc.isMutating({ mutationKey: MUTATION }) <= 1) qc.setQueryData(key(week), summary);
    },
    onError: () => qc.invalidateQueries({ queryKey: ["habits"] }),
  };
  const patch = (fn: (data: HabitWeek) => HabitWeek) =>
    qc.setQueryData<HabitWeek>(key(week), (old) => old && fn(old));
  const patchHabit = (id: number, fn: (h: Habit) => Habit) =>
    patch((d) => ({ ...d, habits: d.habits.map((h) => (h.id === id ? fn(h) : h)) }));

  const add = useMutation({ mutationFn: (habit: NewHabit) => api.createHabit(habit, week), ...settle });
  const edit = useMutation({
    mutationFn: ({ id, ...changes }: { id: number } & Changes) => api.updateHabit(id, changes, week),
    onMutate: ({ id, ...changes }) => patchHabit(id, (h) => ({ ...h, ...changes })),
    ...settle,
  });
  const toggleDay = useMutation({
    mutationFn: ({ id, day, done }: { id: number; day: string; done: boolean }) => api.setHabitDay(id, day, done, week),
    onMutate: ({ id, day, done }) =>
      patchHabit(id, (h) => ({ ...h, days: done ? [...h.days, day].sort() : h.days.filter((d) => d !== day) })),
    ...settle,
  });
  const setMood = useMutation({
    mutationFn: ({ day, value }: { day: string; value: number | null }) => api.setMood(day, value, week),
    onMutate: ({ day, value }) =>
      patch((d) => {
        const mood = { ...d.mood };
        if (value === null) delete mood[day];
        else mood[day] = value;
        return { ...d, mood };
      }),
    ...settle,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteHabit(id, week),
    onMutate: (id) => patch((d) => ({ ...d, habits: d.habits.filter((h) => h.id !== id) })),
    onSuccess: ({ deleted, ...summary }) => {
      settle.onSuccess(summary);
      // Deshacer lo vuelve a crear con todos sus días, también los de otras semanas.
      showToast("Hábito eliminado", () => {
        api
          .createHabit(deleted, week)
          .then((restored) => qc.setQueryData(key(week), restored))
          .catch(() => qc.invalidateQueries({ queryKey: ["habits"] }));
      });
    },
    mutationKey: MUTATION,
    onError: settle.onError,
  });

  return { add, edit, toggleDay, setMood, remove };
}
