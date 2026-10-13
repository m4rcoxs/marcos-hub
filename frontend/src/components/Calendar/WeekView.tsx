import type { ParsedEvent } from "../../hooks/useEvents";
import { cn } from "../../lib/cn";
import { addDays, fmtTime, fmtWeekday, sameDay } from "../../lib/dates";
import { entregasOn } from "../../lib/taskDays";
import type { Task } from "../../lib/types";

interface Props {
  weekStart: Date;
  events: ParsedEvent[];
  tasks: Task[];
  onPickDay: (d: Date) => void;
  onOpenEntrega: (id: number, from: Element) => void;
}

export function WeekView({ weekStart, events, tasks, onPickDay, onOpenEntrega }: Props) {
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const eventsOn = (day: Date) => {
    const next = addDays(day, 1);
    return events
      .filter((e) => e.startDate < next && e.endDate > day)
      .sort((a, b) => Number(b.all_day) - Number(a.all_day) || +a.startDate - +b.startDate);
  };

  return (
    <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-7">
      {days.map((day) => {
        const list = eventsOn(day);
        const isToday = sameDay(day, today);
        return (
          <button
            key={day.toISOString()}
            onClick={() => onPickDay(day)}
            className="flex min-h-28 flex-col gap-1.5 bg-surface p-2.5 text-left transition hover:bg-bg sm:min-h-[22rem]"
          >
            <div className="mb-1 flex items-baseline gap-1.5">
              <span className="text-[11px] text-muted">{fmtWeekday(day)}</span>
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full text-sm",
                  isToday ? "bg-danger font-semibold text-white" : "text-ink",
                )}
              >
                {day.getDate()}
              </span>
            </div>
            {list.map((e) => (
              <div key={e.id} className="text-xs leading-tight" title={e.title}>
                {!e.all_day && <div className="text-[10px] tabular-nums text-muted">{fmtTime(e.startDate)}</div>}
                <div className={cn("truncate", e.all_day ? "rounded bg-accent-soft px-1.5 py-0.5 font-medium text-accent" : "text-ink")}>
                  {e.title}
                </div>
              </div>
            ))}
            {entregasOn(tasks, day).map((t) => (
              <div
                key={`t${t.id}`}
                title={`Entrega: ${t.title}`}
                data-task-color={t.color}
                // Está dentro del botón del día: el toque abre la entrega, no el día.
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenEntrega(t.id, e.currentTarget);
                }}
                className="max-w-full truncate rounded bg-[var(--tc-soft)] px-1.5 py-0.5 text-xs font-medium leading-tight text-[var(--tc)]"
              >
                {t.title}
              </div>
            ))}
          </button>
        );
      })}
    </div>
  );
}
