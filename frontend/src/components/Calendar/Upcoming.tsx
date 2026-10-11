import { useMemo } from "react";
import { useEvents } from "../../hooks/useEvents";
import { addDays, fmtShortDate, fmtTime, fmtWeekday, sameDay, startOfDay } from "../../lib/dates";

const DAYS_AHEAD = 14;
const MAX_ITEMS = 5;

const dayLabel = (d: Date, today: Date) => {
  if (sameDay(d, today)) return "Hoy";
  if (sameDay(d, addDays(today, 1))) return "Mañana";
  return `${fmtWeekday(d)} ${fmtShortDate(d)}`;
};

/** Los próximos eventos de un vistazo, sin tener que recorrer el calendario. */
export function Upcoming() {
  const [start, end] = useMemo(() => {
    const s = startOfDay(new Date());
    return [s, addDays(s, DAYS_AHEAD)];
  }, []);
  const { data: events = [], isLoading } = useEvents(start, end);

  const now = new Date();
  const next = events
    .filter((e) => e.endDate > now)
    .sort((a, b) => +a.startDate - +b.startDate)
    .slice(0, MAX_ITEMS);

  return (
    <section className="card">
      <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-wide text-muted">Próximos eventos</h2>

      {!isLoading && next.length === 0 && (
        <p className="py-4 text-[15px] text-muted">Nada en las próximas dos semanas.</p>
      )}

      <ul className="divide-y divide-line">
        {next.map((e) => {
          // Un evento ya empezado (o de varios días) se muestra como de hoy.
          const day = e.startDate < start ? start : e.startDate;
          return (
            <li key={e.id} className="flex items-center gap-3 py-2.5">
              <span className="h-9 w-1 shrink-0 rounded-full bg-accent" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-medium text-ink">{e.title}</div>
                {e.location && <div className="truncate text-[13px] text-muted">{e.location}</div>}
              </div>
              <div className="shrink-0 text-right">
                <div className="text-[13px] font-medium text-ink">{dayLabel(day, now)}</div>
                <div className="text-[13px] tabular-nums text-muted">
                  {e.all_day ? "Todo el día" : fmtTime(e.startDate)}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
