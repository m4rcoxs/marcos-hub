import { useMemo } from "react";
import { useEvents } from "../../hooks/useEvents";
import { useTasks } from "../../hooks/useTasks";
import { addDays, fmtShortDate, fmtTime, fmtWeekday, isoDate, sameDay, startOfDay } from "../../lib/dates";
import type { TaskColor } from "../../lib/types";
import { SkeletonRows } from "../Splash";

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
  /** Solo las entregas llevan color propio; los eventos van en azul. */
  color?: TaskColor;
}

/** Lo que viene en las próximas dos semanas, de un vistazo: los eventos del
 *  calendario de Apple y las entregas de las tareas. */
export function Upcoming() {
  const [start, end] = useMemo(() => {
    const s = startOfDay(new Date());
    return [s, addDays(s, DAYS_AHEAD)];
  }, []);
  const { data: events = [], isLoading } = useEvents(start, end);
  const { data: tasks = [] } = useTasks();

  const now = new Date();
  const items: Item[] = [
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
    ...tasks
      .filter((t) => t.due_date && t.due_date >= isoDate(start) && t.due_date < isoDate(end))
      .map((t) => {
        const day = new Date(`${t.due_date}T00:00:00`);
        // Una entrega no tiene hora: va la primera de su día.
        return { key: `t${t.id}`, title: t.title, subtitle: null, day, sortAt: +day - 1, when: "Entrega", color: t.color };
      }),
  ]
    .sort((a, b) => a.sortAt - b.sortAt)
    .slice(0, MAX_ITEMS);

  return (
    <section className="card">
      <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-wide text-muted">Próximos eventos y entregas</h2>

      {isLoading && items.length === 0 && <SkeletonRows />}
      {!isLoading && items.length === 0 && (
        <p className="py-4 text-[15px] text-muted">Nada en las próximas dos semanas.</p>
      )}

      <ul className="divide-y divide-line">
        {items.map((item) => (
          <li key={item.key} data-task-color={item.color} className="flex items-center gap-3 py-2.5">
            <span className={`h-9 w-1 shrink-0 rounded-full ${item.color ? "bg-[var(--tc-solid)]" : "bg-accent"}`} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-medium text-ink">{item.title}</div>
              {item.subtitle && <div className="truncate text-[13px] text-muted">{item.subtitle}</div>}
            </div>
            <div className="shrink-0 text-right">
              <div className="text-[13px] font-medium text-ink">{dayLabel(item.day, now)}</div>
              <div className={`text-[13px] tabular-nums ${item.color ? "font-medium text-[var(--tc)]" : "text-muted"}`}>
                {item.when}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
