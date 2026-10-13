import { useEffect, useMemo, useRef, useState } from "react";
import type { ParsedEvent } from "../../hooks/useEvents";
import { fmtTime, minutesOfDay, sameDay } from "../../lib/dates";
import { entregasOn } from "../../lib/taskDays";
import type { Task } from "../../lib/types";
import { RepeatIcon } from "../icons";

const HOUR_PX = 52;
/** Hora a la que se abre un día sin eventos. */
const MORNING_HOUR = 7;

interface Positioned {
  ev: ParsedEvent;
  top: number;
  height: number;
  col: number;
  cols: number;
}

/** Reparte en columnas los eventos que se solapan. */
function layout(events: ParsedEvent[], day: Date, firstHour: number): Positioned[] {
  const dayStart = new Date(day);
  const dayEnd = new Date(day.getTime() + 86_400_000);
  const sorted = [...events].sort((a, b) => +a.startDate - +b.startDate || +b.endDate - +a.endDate);

  const out: Positioned[] = [];
  let cluster: Positioned[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    cluster.forEach((p) => (p.cols = colEnds.length));
    out.push(...cluster);
    cluster = [];
    colEnds = [];
  };

  for (const ev of sorted) {
    const s = Math.max(+ev.startDate, +dayStart);
    const e = Math.min(+ev.endDate, +dayEnd);
    if (s >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= s);
    if (col === -1) col = colEnds.push(e) - 1;
    else colEnds[col] = e;
    clusterEnd = Math.max(clusterEnd, e);

    const startMin = (s - +dayStart) / 60_000;
    const endMin = (e - +dayStart) / 60_000;
    cluster.push({
      ev,
      top: ((startMin - firstHour * 60) / 60) * HOUR_PX,
      height: Math.max(((endMin - startMin) / 60) * HOUR_PX, 22),
      col,
      cols: 1,
    });
  }
  flush();
  return out;
}

interface Props {
  day: Date;
  events: ParsedEvent[];
  tasks: Task[];
  loading: boolean;
  onOpenEntrega: (id: number, from: Element) => void;
}

export function DayView({ day, events, tasks, loading, onOpenEntrega }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);

  const allDay = events.filter((e) => e.all_day);
  const timed = events.filter((e) => !e.all_day);
  const dayTasks = entregasOn(tasks, day);

  // Siempre el día entero: la zona de horas tiene altura fija y se desplaza.
  const firstHour = 0;
  const hours = Array.from({ length: 24 }, (_, i) => i);

  const positioned = useMemo(() => layout(timed, day, firstHour), [timed, day]);
  const isToday = sameDay(day, now);
  const nowTop = (minutesOfDay(now) / 60) * HOUR_PX;

  // Al abrir un día, la vista empieza cerca de lo interesante: la hora actual
  // si es hoy; si no, el primer evento o, a falta de eventos, la mañana.
  useEffect(() => {
    if (!scrollRef.current) return;
    const firstEvent = positioned.length ? Math.min(...positioned.map((p) => p.top)) : MORNING_HOUR * HOUR_PX;
    const anchor = isToday ? nowTop - HOUR_PX * 1.5 : firstEvent - HOUR_PX * 0.5;
    scrollRef.current.scrollTop = Math.max(anchor, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isToday, day.getTime(), positioned.length > 0]);

  return (
    <div className="flex min-h-0 flex-col">
      {allDay.length + dayTasks.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5 pl-12">
          {allDay.map((e) => (
            <span key={e.id} className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">
              {e.title}
            </span>
          ))}
          {dayTasks.map((t) => (
            <button
              key={`t${t.id}`}
              data-task-color={t.color}
              onClick={(e) => onOpenEntrega(t.id, e.currentTarget)}
              className="rounded-md bg-[var(--tc-soft)] px-2 py-0.5 text-xs font-medium text-[var(--tc)] active:opacity-60"
            >
              Entrega: {t.title}
            </button>
          ))}
        </div>
      )}

      <div
        ref={scrollRef}
        className="relative h-[26rem] overflow-y-auto overscroll-contain pr-1 pt-2 lg:h-[calc(100dvh-19rem)] lg:min-h-80"
      >
        <div className="relative" style={{ height: hours.length * HOUR_PX }}>
          {hours.map((h, i) => (
            <div key={h} className="absolute inset-x-0 flex" style={{ top: i * HOUR_PX }}>
              <span className="w-12 -translate-y-2 pr-3 text-right text-[11px] tabular-nums text-muted">
                {String(h).padStart(2, "0")}:00
              </span>
              <div className="flex-1 border-t border-line/70" />
            </div>
          ))}

          <div className="absolute inset-y-0 left-12 right-0">
            {positioned.map(({ ev, top, height, col, cols }) => (
              <div
                key={ev.id}
                title={[ev.title, ev.location, ev.calendar].filter(Boolean).join(" · ")}
                className="absolute overflow-hidden rounded-md border-l-[3px] border-accent bg-accent-soft px-2 py-1 text-xs"
                style={{
                  top: top + 1,
                  height: height - 2,
                  left: `calc(${(col / cols) * 100}% + 4px)`,
                  width: `calc(${100 / cols}% - 6px)`,
                }}
              >
                <div className="flex items-center gap-1 font-semibold text-accent">
                  <span className="truncate">{ev.title}</span>
                  {ev.recurring && <RepeatIcon width={11} height={11} className="shrink-0 opacity-60" />}
                </div>
                {height > 34 && (
                  <div className="truncate text-[11px] tabular-nums text-accent/80">
                    {fmtTime(ev.startDate)}–{fmtTime(ev.endDate)}
                    {ev.location ? ` · ${ev.location}` : ""}
                  </div>
                )}
              </div>
            ))}

            {isToday && nowTop >= 0 && nowTop <= hours.length * HOUR_PX && (
              <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: nowTop }}>
                <span className="-ml-1 size-2 rounded-full bg-danger" />
                <span className="h-px flex-1 bg-danger" />
              </div>
            )}
          </div>
        </div>

        {!loading && events.length === 0 && (
          <p
            className="pointer-events-none absolute inset-x-0 text-center text-[15px] text-muted"
            style={{ top: (MORNING_HOUR + 2.5) * HOUR_PX }}
          >
            Sin eventos
          </p>
        )}
      </div>
    </div>
  );
}
