import { useMemo, useState } from "react";
import { useEvents } from "../../hooks/useEvents";
import { useTaskActions, useTasks } from "../../hooks/useTasks";
import { cn } from "../../lib/cn";
import { useToday } from "../../hooks/useToday";
import { addDays, fmtShortDate, fmtTime, fmtWeekday, isoDate, sameDay } from "../../lib/dates";
import type { TaskColor } from "../../lib/types";
import { anchorOf, useUI } from "../../stores/uiStore";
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
 *  perder de vista. Una entrega se completa aquí con su círculo, y al
 *  tocarla se abre el mismo menú que en el calendario (fecha, color, borrar).
 *  Con `day`, la agenda de ese día (Inicio): sus eventos y entregas, y las
 *  vencidas si es hoy. */
export function Upcoming({ day }: { day?: Date }) {
  const { complete } = useTaskActions();
  const openEntrega = useUI((s) => s.openEntrega);
  // Como en la lista de tareas: primero se marca y se tacha, luego desaparece.
  const [checking, setChecking] = useState<number[]>([]);
  const check = (id: number) => {
    if (checking.includes(id)) return;
    setChecking((ids) => [...ids, id]);
    setTimeout(() => complete.mutate(id), COMPLETE_DELAY_MS);
  };

  // Con la app abierta de un día para otro (en el móvil pasa a menudo), "hoy"
  // tiene que avanzar solo: si no, lo vencido y lo próximo salían del día anterior.
  const todayDate = useToday();
  const start = day ?? todayDate;
  const end = useMemo(() => addDays(start, day ? 1 : DAYS_AHEAD), [start, day]);
  const { data: events = [], isLoading } = useEvents(start, end);
  const { data: tasks = [] } = useTasks();

  const now = new Date();
  const today = isoDate(todayDate);
  // En la agenda de otro día no salen las vencidas: solo las de ese día.
  const from = day && !sameDay(day, todayDate) ? isoDate(day) : "";
  const entregas: Item[] = tasks
    .filter((t) => t.due_date && t.due_date >= from && t.due_date < isoDate(end))
    .map((t) => {
      const day = new Date(`${t.due_date}T00:00:00`);
      const overdue = t.due_date! < today;
      const due = t.due_time ? new Date(`${t.due_date}T${t.due_time}:00`) : null;
      return {
        key: `t${t.id}`,
        title: t.title,
        subtitle: null,
        day,
        // Sin hora, va la primera de su día.
        sortAt: due ? +due : +day - 1,
        when: overdue ? "Vencida" : due ? `Hasta las ${t.due_time}` : "Entrega",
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
  const items = [...overdue, ...(day ? upcoming : upcoming.slice(0, MAX_ITEMS))];

  return (
    <section className="section">
      <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-wide text-muted">
        {day ? "Agenda" : "Próximos eventos y entregas"}
      </h2>

      {isLoading && items.length === 0 && <SkeletonRows />}
      {!isLoading && items.length === 0 && (
        <p className="py-4 text-[15px] text-muted">{day ? "Nada este día." : "Nada en las próximas dos semanas."}</p>
      )}

      <ul className="divide-y divide-line">
        {items.map((item) => {
          const checked = item.taskId !== undefined && checking.includes(item.taskId);
          // Título y fecha: en las entregas, todo ello abre su menú.
          const content = (
            <>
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
                {(!day || item.overdue) && (
                  <div className={cn("text-[13px] font-medium", item.overdue ? "text-danger" : "text-ink")}>
                    {item.overdue ? fmtShortDate(item.day) : dayLabel(item.day, now)}
                  </div>
                )}
                <div
                  className={cn(
                    "text-[13px] tabular-nums",
                    item.overdue
                      ? "font-medium text-danger"
                      : item.color
                        ? "font-medium text-[var(--tc)]"
                        : "text-muted",
                  )}
                >
                  {item.when}
                </div>
              </div>
            </>
          );
          return (
            <li key={item.key} data-task-color={item.color} className="flex items-center gap-3 py-2.5">
              {/* Todas las filas llevan la barra de su color (azul los eventos);
                  las entregas, además, su círculo para completarlas aquí. */}
              <span
                className={cn("h-9 w-1 shrink-0 rounded-full", item.color ? "bg-[var(--tc-solid)]" : "bg-event")}
              />
              {item.taskId !== undefined && (
                <button
                  onClick={() => check(item.taskId!)}
                  aria-label={`Marcar "${item.title}" como completada`}
                  className={cn(
                    "grid size-[22px] shrink-0 place-items-center rounded-full border-[1.5px] border-[var(--tc-solid)] transition active:scale-90",
                    checked ? "bg-[var(--tc-solid)] text-white" : "pointer-fine:hover:bg-[var(--tc-soft)]",
                  )}
                >
                  {checked && <CheckIcon width={13} height={13} strokeWidth={3} />}
                </button>
              )}
              {item.taskId !== undefined ? (
                <button
                  onClick={(e) => openEntrega({ id: item.taskId!, anchor: anchorOf(e.currentTarget) })}
                  aria-label={`Abrir "${item.title}"`}
                  className="-my-1 flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 text-left transition-opacity active:opacity-60"
                >
                  {content}
                </button>
              ) : (
                content
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
