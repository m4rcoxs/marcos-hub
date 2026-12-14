import { useMemo } from "react";
import type { ParsedEvent } from "../../hooks/useEvents";
import { cn } from "../../lib/cn";
import { addDays, fmtLongDate, fmtTime, sameDay } from "../../lib/dates";
import { entregasOn } from "../../lib/taskDays";
import type { Task } from "../../lib/types";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];
const MAX_PILLS = 3;

interface Props {
  /** Lunes de la primera semana que se pinta (puede ser del mes anterior). */
  gridStart: Date;
  /** Día seleccionado; su mes es el que se muestra. */
  selected: Date;
  events: ParsedEvent[];
  tasks: Task[];
  onSelect: (d: Date) => void;
  onOpenDay: (d: Date) => void;
  /** Abre la hoja para gestionar una entrega. */
  onOpenEntrega: (id: number, from: Element) => void;
  /** Widget de Inicio: en el móvil, filas bajas y sin líneas. */
  compact?: boolean;
}

interface Cell {
  day: Date;
  events: ParsedEvent[];
  tasks: Task[];
}

const byStart = (a: ParsedEvent, b: ParsedEvent) =>
  Number(b.all_day) - Number(a.all_day) || +a.startDate - +b.startDate;

export function MonthView({ gridStart, selected, events, tasks, onSelect, onOpenDay, onOpenEntrega, compact }: Props) {
  const today = new Date();

  const weeks = useMemo(() => {
    const month = selected.getMonth();
    const rows: Cell[][] = [];
    for (let w = 0; w < 6; w++) {
      const first = addDays(gridStart, w * 7);
      // La sexta fila solo se pinta si todavía cae dentro del mes.
      if (w > 3 && first.getMonth() !== month && addDays(first, -1).getMonth() !== month) break;
      rows.push(
        Array.from({ length: 7 }, (_, i) => {
          const day = addDays(first, i);
          const next = addDays(day, 1);
          return {
            day,
            events: events.filter((e) => e.startDate < next && e.endDate > day).sort(byStart),
            tasks: entregasOn(tasks, day),
          };
        }),
      );
    }
    return rows;
  }, [gridStart, selected, events, tasks]);

  const current = weeks.flat().find((c) => sameDay(c.day, selected));
  const selectedEvents = current?.events ?? [];
  const selectedTasks = current?.tasks ?? [];

  return (
    <div>
      <div className="grid grid-cols-7 pb-1.5 text-center text-[11px] font-semibold text-muted">
        {WEEKDAYS.map((d, i) => (
          <span key={d} className={i > 4 ? "text-faint" : undefined}>
            {d}
          </span>
        ))}
      </div>

      {weeks.map((week) => (
        <div key={week[0].day.toISOString()} className={cn("grid grid-cols-7 border-line", compact ? "sm:border-t" : "border-t")}>
          {week.map(({ day, events: list, tasks: dayTasks }) => {
            const isToday = sameDay(day, today);
            const isSelected = sameDay(day, selected);
            const outside = day.getMonth() !== selected.getMonth();
            const total = list.length + dayTasks.length;
            const shown = total > MAX_PILLS ? MAX_PILLS - 1 : MAX_PILLS;
            const pills = [
              ...list.map((e) => ({
                key: e.id,
                text: e.title,
                kind: e.all_day ? "allday" : "event",
                color: undefined,
                taskId: undefined,
              })),
              ...dayTasks.map((t) => ({ key: `t${t.id}`, text: t.title, kind: "task", color: t.color, taskId: t.id })),
            ];
            return (
              <button
                key={day.toISOString()}
                onClick={() => onSelect(day)}
                onDoubleClick={() => onOpenDay(day)}
                aria-label={
                  fmtLongDate(day) +
                  (list.length ? `, ${list.length} eventos` : "") +
                  (dayTasks.length ? `, ${dayTasks.length} entregas` : "")
                }
                aria-pressed={isSelected}
                className={cn(compact ? "min-h-11 py-1" : "min-h-14 py-1.5", "flex min-w-0 flex-col items-center gap-1 rounded-lg px-0.5 transition-colors active:bg-fill sm:min-h-24 sm:items-stretch pointer-fine:hover:bg-fill/60")}
              >
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center self-center rounded-full text-[15px] tabular-nums transition-colors",
                    isToday && isSelected && "bg-danger font-semibold text-white",
                    isToday && !isSelected && "font-semibold text-danger",
                    !isToday && isSelected && "bg-ink font-semibold text-bg",
                    !isToday && !isSelected && (outside ? "text-faint" : "text-ink"),
                  )}
                >
                  {day.getDate()}
                </span>

                {/* Móvil: un punto gris si hay eventos y uno por entrega, con su color */}
                <span className="flex h-1.5 gap-1 sm:hidden">
                  {list.length > 0 && <span className="size-1.5 rounded-full bg-muted" />}
                  {dayTasks.slice(0, 3).map((t) => (
                    <span key={t.id} data-task-color={t.color} className="size-1.5 rounded-full bg-[var(--tc-solid)]" />
                  ))}
                </span>

                {/* Pantallas anchas: eventos y entregas, hasta tres */}
                <span className={cn("hidden min-w-0 flex-col gap-0.5 sm:flex", outside && "opacity-50")}>
                  {pills.slice(0, shown).map((p) => (
                    <span
                      key={p.key}
                      data-task-color={p.color}
                      // Una entrega abre su menú; está dentro del botón del día,
                      // así que el toque no debe llegar a él.
                      onClick={
                        p.taskId === undefined
                          ? undefined
                          : (e) => {
                              e.stopPropagation();
                              onOpenEntrega(p.taskId, e.currentTarget);
                            }
                      }
                      className={cn(
                        "truncate rounded px-1 text-left text-[11px] leading-[1.45]",
                        p.kind === "allday" && "bg-event-soft font-medium text-event",
                        p.kind === "task" && "bg-[var(--tc-soft)] font-medium text-[var(--tc)]",
                        p.kind === "event" && "text-ink",
                      )}
                    >
                      {p.kind === "event" && (
                        <span className="mr-1 inline-block size-1.5 rounded-full bg-event align-middle" />
                      )}
                      {p.text}
                    </span>
                  ))}
                  {total > MAX_PILLS && (
                    <span className="px-1 text-left text-[11px] text-muted">+{total - shown} más</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ))}

      {/* Agenda del día seleccionado */}
      <div className="mt-2 border-t border-line pt-3">
        <div className="mb-1 flex items-baseline justify-between">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">{fmtLongDate(selected)}</h3>
          <button onClick={() => onOpenDay(selected)} className="text-[15px] text-accent active:opacity-60">
            Ver día
          </button>
        </div>
        {selectedEvents.length + selectedTasks.length === 0 ? (
          <p className="py-2 text-[15px] text-muted">Nada este día</p>
        ) : (
          <ul className="divide-y divide-line">
            {selectedEvents.map((e) => (
              <li key={e.id} className="flex items-center gap-3 py-2">
                <span className="h-8 w-1 shrink-0 rounded-full bg-event" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-medium text-ink">{e.title}</div>
                  {e.location && <div className="truncate text-[13px] text-muted">{e.location}</div>}
                </div>
                <div className="shrink-0 text-right text-[13px] tabular-nums text-muted">
                  {e.all_day ? (
                    "Todo el día"
                  ) : (
                    <>
                      <div className="text-ink">{fmtTime(e.startDate)}</div>
                      <div>{fmtTime(e.endDate)}</div>
                    </>
                  )}
                </div>
              </li>
            ))}
            {selectedTasks.map((t) => (
              <li key={`t${t.id}`} data-task-color={t.color}>
                <button
                  onClick={(e) => onOpenEntrega(t.id, e.currentTarget)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors active:bg-fill pointer-fine:hover:bg-fill/60"
                >
                  <span className="h-8 w-1 shrink-0 rounded-full bg-[var(--tc-solid)]" />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-ink">{t.title}</span>
                  <span className="shrink-0 text-[13px] font-medium text-[var(--tc)]">
                    {t.due_time ? `Hasta las ${t.due_time}` : "Entrega"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
