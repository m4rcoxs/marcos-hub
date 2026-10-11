import { useMemo } from "react";
import { useEvents } from "../../hooks/useEvents";
import { cn } from "../../lib/cn";
import { addDays, fmtLongDate, fmtRange, sameDay, startOfDay, startOfWeek } from "../../lib/dates";
import { useUI } from "../../stores/uiStore";
import { ChevronLeft, ChevronRight } from "../icons";
import { DayView } from "./DayView";
import { WeekView } from "./WeekView";

export function Calendar() {
  const { calendarMode: mode, setCalendarMode, cursorDate, setCursorDate } = useUI();

  const [rangeStart, rangeEnd] = useMemo(() => {
    const start = mode === "day" ? startOfDay(cursorDate) : startOfWeek(cursorDate);
    return [start, addDays(start, mode === "day" ? 1 : 7)];
  }, [mode, cursorDate]);

  const { data: events = [], isLoading, error } = useEvents(rangeStart, rangeEnd);
  const step = mode === "day" ? 1 : 7;
  const isToday = mode === "day" ? sameDay(cursorDate, new Date()) : sameDay(startOfWeek(new Date()), rangeStart);

  return (
    <section className="card flex min-h-0 flex-col">
      <header className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-3">
        <h2 className="mr-auto basis-full text-[17px] font-semibold text-ink sm:basis-auto">
          {mode === "day" ? fmtLongDate(cursorDate) : fmtRange(rangeStart, addDays(rangeEnd, -1))}
        </h2>

        <div className="flex rounded-[9px] bg-fill p-0.5 text-[13px] font-medium">
          {(["day", "week"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setCalendarMode(m)}
              className={cn(
                "rounded-[7px] px-3 py-1 transition",
                mode === m ? "bg-surface text-ink shadow-sm dark:bg-faint" : "text-muted hover:text-ink",
              )}
            >
              {m === "day" ? "Día" : "Semana"}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center text-accent sm:ml-0">
          <button aria-label="Anterior" onClick={() => setCursorDate(addDays(cursorDate, -step))} className="grid size-8 place-items-center rounded-full hover:bg-fill active:opacity-60">
            <ChevronLeft />
          </button>
          <button
            onClick={() => setCursorDate(new Date())}
            disabled={isToday}
            className="rounded-full px-2 py-1 text-[15px] active:opacity-60 disabled:text-faint"
          >
            Hoy
          </button>
          <button aria-label="Siguiente" onClick={() => setCursorDate(addDays(cursorDate, step))} className="grid size-8 place-items-center rounded-full hover:bg-fill active:opacity-60">
            <ChevronRight />
          </button>
        </div>
      </header>

      {error ? (
        <p className="text-sm text-muted">No se pudo cargar el calendario: {(error as Error).message}</p>
      ) : mode === "day" ? (
        <DayView day={rangeStart} events={events} loading={isLoading} />
      ) : (
        <WeekView weekStart={rangeStart} events={events} onPickDay={(d) => { setCursorDate(d); setCalendarMode("day"); }} />
      )}
    </section>
  );
}
