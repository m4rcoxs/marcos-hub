import { useMemo } from "react";
import { useEvents } from "../../hooks/useEvents";
import { cn } from "../../lib/cn";
import {
  addDays,
  addMonths,
  fmtLongDate,
  fmtMonth,
  fmtRange,
  sameDay,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "../../lib/dates";
import { useUI, type CalendarMode } from "../../stores/uiStore";
import { ChevronLeft, ChevronRight } from "../icons";
import { DayView } from "./DayView";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";

const MODES: { value: CalendarMode; label: string }[] = [
  { value: "day", label: "Día" },
  { value: "week", label: "Semana" },
  { value: "month", label: "Mes" },
];

export function Calendar() {
  const { calendarMode: mode, setCalendarMode, cursorDate, setCursorDate } = useUI();

  const [rangeStart, rangeEnd] = useMemo(() => {
    if (mode === "day") {
      const start = startOfDay(cursorDate);
      return [start, addDays(start, 1)];
    }
    if (mode === "week") {
      const start = startOfWeek(cursorDate);
      return [start, addDays(start, 7)];
    }
    // Mes: seis semanas completas desde el lunes de la primera.
    const start = startOfWeek(startOfMonth(cursorDate));
    return [start, addDays(start, 42)];
  }, [mode, cursorDate]);

  const { data: events = [], isLoading, error } = useEvents(rangeStart, rangeEnd);

  const move = (direction: 1 | -1) =>
    setCursorDate(
      mode === "month" ? addMonths(cursorDate, direction) : addDays(cursorDate, direction * (mode === "day" ? 1 : 7)),
    );
  const isToday =
    mode === "week" ? sameDay(startOfWeek(new Date()), rangeStart) : sameDay(cursorDate, new Date());
  const title =
    mode === "day"
      ? fmtLongDate(cursorDate)
      : mode === "week"
        ? fmtRange(rangeStart, addDays(rangeEnd, -1))
        : fmtMonth(cursorDate);
  const openDay = (d: Date) => {
    setCursorDate(d);
    setCalendarMode("day");
  };

  return (
    <section className="card flex min-h-0 flex-col">
      <header className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-3">
        <h2 className="mr-auto basis-full text-[17px] font-semibold text-ink sm:basis-auto">{title}</h2>

        <div className="flex rounded-[9px] bg-fill p-0.5 text-[13px] font-medium">
          {MODES.map((m) => (
            <button
              key={m.value}
              onClick={() => setCalendarMode(m.value)}
              aria-pressed={mode === m.value}
              className={cn(
                "rounded-[7px] px-3 py-1 transition",
                mode === m.value ? "bg-surface text-ink shadow-sm dark:bg-faint" : "text-muted hover:text-ink",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center text-accent sm:ml-0">
          <button aria-label="Anterior" onClick={() => move(-1)} className="grid size-8 place-items-center rounded-full hover:bg-fill active:opacity-60">
            <ChevronLeft />
          </button>
          <button
            onClick={() => setCursorDate(new Date())}
            disabled={isToday}
            className="rounded-full px-2 py-1 text-[15px] active:opacity-60 disabled:text-faint"
          >
            Hoy
          </button>
          <button aria-label="Siguiente" onClick={() => move(1)} className="grid size-8 place-items-center rounded-full hover:bg-fill active:opacity-60">
            <ChevronRight />
          </button>
        </div>
      </header>

      {error ? (
        <p className="text-sm text-muted">No se pudo cargar el calendario: {(error as Error).message}</p>
      ) : mode === "day" ? (
        <DayView day={rangeStart} events={events} loading={isLoading} />
      ) : mode === "week" ? (
        <WeekView weekStart={rangeStart} events={events} onPickDay={openDay} />
      ) : (
        <MonthView gridStart={rangeStart} selected={cursorDate} events={events} onSelect={setCursorDate} onOpenDay={openDay} />
      )}
    </section>
  );
}
