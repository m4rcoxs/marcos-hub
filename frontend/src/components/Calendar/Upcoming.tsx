import { useMemo, useState } from "react";
import { useEvents } from "../../hooks/useEvents";
import { useTaskActions, useTasks } from "../../hooks/useTasks";
import { cn } from "../../lib/cn";
import { addDays, fmtShortDate, fmtTime, fmtWeekday, isoDate, sameDay, startOfDay } from "../../lib/dates";
import type { TaskColor } from "../../lib/types";
import { CheckIcon } from "../icons";
import { SkeletonRows } from "../Splash";

const COMPLETE_DELAY_MS = 380;
const DAYS_AHEAD = 14;
const MAX_ITEMS = 6;

const dayLabel = (d: Date, today: Date) => {
  if (sameDay(d, today)) return "Hoy";
  if (sameDay(d, addDays(today, 1))) return "Mañana";
  return `${fmtWeekday(d)} ${fmtShortDate(d)}`;
};

interface Item {
  key: string;
  title: string;
  subtitle: string | null;
  /** Día en el que se muestra y momento por el que se ordena. */
  day: Date;
  sortAt: number;
  when: string;
  /** Solo las entregas: su id (para abrirla), su color y si ya ha vencido. */
  taskId?: number;
  color?: TaskColor;
  overdue?: boolean;
}

/** Lo que viene en las próximas dos semanas, de un vistazo: los eventos del
 *  calendario de Apple y las entregas. Las entregas vencidas se quedan
 *  arriba, en rojo, hasta que se marcan como hechas: son las que no hay que
 *  perder de vista. Una entrega se completa aquí con su círculo; lo demás
 *  (fecha, color, borrar) se hace tocándola en el calendario. */
export function Upcoming() {
  const { complete } = useTaskActions();
  // Como en la lista de tareas: primero se marca y se tacha, luego desaparece.
  const [checking, setChecking] = useState<number[]>([]);
  const check = (id: number) => {
    if (checking.includes(id)) return;
    setChecking((ids) => [...ids, id]);
    setTimeout(() => complete.mutate(id), COMPLETE_DELAY_MS);
  };

  const [start, end] = useMemo(() => {
    const s = startOfDay(new Date());
    return [s, addDays(s, DAYS_AHEAD)];
  }, []);
  const { data: events = [], isLoading } = useEvents(start, end);
  const { data: tasks = [] } = useTasks();

  const now = new Date();
  const today = isoDate(start);
  const entregas: Item[] = tasks
    .filter((t) => t.due_date && t.due_date < isoDate(end))
    .map((t) => {
      const day = new Date(`${t.due_date}T00:00:00`);
      const overdue = t.due_date! < today;
      return {
        key: `t${t.id}`,
        title: t.title,
        subtitle: null,
        day,
        // Una entrega no tiene hora: va la primera de su día.
        sortAt: +day - 1,
        when: overdue ? "Vencida" : "Entrega",
        taskId: t.id,
        color: t.color,
        overdue,
      };
    });
  const overdue = entregas.filter((e) => e.overdue).sort((a, b) => a.sortAt - b.sortAt);

  const upcoming: Item[] = [
    ...events
      .filter((e) => e.endDate > now)
      .map((e) => {
        // Un evento ya empezado (o de varios días) se muestra como de hoy.
        const day = e.startDate < start ? start : e.startDate;
        return {
          key: e.id,
          title: e.title,
          subtitle: e.location,
          day,
          sortAt: +day,
          when: e.all_day ? "Todo el día" : fmtTime(e.startDate),
        };
      }),
    ...entregas.filter((e) => !e.overdue),
  ].sort((a, b) => a.sortAt - b.sortAt);

  // Las vencidas no cuentan para el límite: siempre se ven todas.
  const items = [...overdue, ...upcoming.slice(0, MAX_ITEMS)];

  return (
    <section className="card">
      <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-wide text-muted">Próximos eventos y entregas</h2>

      {isLoading && items.length === 0 && <SkeletonRows />}
      {!isLoading && items.length === 0 && (
        <p className="py-4 text-[15px] text-muted">Nada en las próximas dos semanas.</p>
      )}

      <ul className="divide-y divide-line">
        {items.map((item) => {
          const checked = item.taskId !== undefined && checking.includes(item.taskId);
          return (
            <li key={item.key} data-task-color={item.color} className="flex items-center gap-3 py-2.5">
              {/* Las entregas se completan aquí con un toque, igual que las
                  tareas; los eventos llevan su barra azul en el mismo hueco. */}
              <span className="grid w-[22px] shrink-0 place-items-center">
                {item.taskId !== undefined ? (
                  <button
                    onClick={() => check(item.taskId!)}
                    aria-label={`Marcar "${item.title}" como completada`}
                    className={cn(
                      "grid size-[22px] place-items-center rounded-full border-[1.5px] border-[var(--tc-solid)] transition active:scale-90",
                      checked ? "bg-[var(--tc-solid)] text-white" : "pointer-fine:hover:bg-[var(--tc-soft)]",
                    )}
                  >
                    {checked && <CheckIcon width={13} height={13} strokeWidth={3} />}
                  </button>
                ) : (
                  <span className="h-9 w-1 rounded-full bg-accent" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className={cn(
                    "truncate text-[15px] font-medium transition-colors",
                    checked ? "text-muted line-through" : "text-ink",
                  )}
                >
                  {item.title}
                </div>
                {item.subtitle && <div className="truncate text-[13px] text-muted">{item.subtitle}</div>}
              </div>
              <div className="shrink-0 text-right">
                <div className={cn("text-[13px] font-medium", item.overdue ? "text-danger" : "text-ink")}>
                  {item.overdue ? fmtShortDate(item.day) : dayLabel(item.day, now)}
                </div>
                <div
                  className={cn(
                    "text-[13px] tabular-nums",
                    item.overdue ? "font-medium text-danger" : item.color ? "font-medium text-[var(--tc)]" : "text-muted",
                  )}
                >
                  {item.when}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
