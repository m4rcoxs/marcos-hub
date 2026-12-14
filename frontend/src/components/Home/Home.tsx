import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useEvents } from "../../hooks/useEvents";
import { useHabits } from "../../hooks/useHabits";
import { useTasks } from "../../hooks/useTasks";
import { useToday } from "../../hooks/useToday";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { addDays, isoDate, startOfWeek } from "../../lib/dates";
import { entregasOn } from "../../lib/taskDays";
import { anchorOf, useUI } from "../../stores/uiStore";
import { Upcoming } from "../Calendar/Upcoming";
import { ProgressRing, Rings, thousands } from "../Habits/Rings";
import { HeadlinesWidget } from "../News/HeadlinesWidget";
import { TodoList } from "../TodoList/TodoList";

const LETTERS = ["D", "L", "M", "X", "J", "V", "S"];
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

/** Inicio (diciembre de 2026, la propuesta "Hoy con widgets" que eligió
 *  Marcos): los próximos 7 días, unos widgets (la próxima entrega con su
 *  cuenta atrás, los anillos y los pasos), el plan de la mañana, la agenda
 *  del día elegido, las tareas y los titulares. En el móvil, en ese orden;
 *  en pantallas anchas, el día a la izquierda y los widgets a la derecha. */
export function Home() {
  const today = useToday();
  // Días desde hoy: así a medianoche la tira avanza sola.
  const [offset, setOffset] = useState(0);
  const day = addDays(today, offset);

  return (
    <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start lg:gap-12">
      <div className="contents lg:flex lg:flex-col lg:gap-8">
        <div className="order-1 lg:order-none">
          <DayStrip today={today} offset={offset} onPick={setOffset} />
        </div>
        <div className="order-4 lg:order-none">
          <Upcoming day={day} />
        </div>
        <div className="order-5 lg:order-none">
          <TodoList />
        </div>
      </div>
      <div className="contents lg:flex lg:flex-col lg:gap-8">
        <div className="order-2 lg:order-none">
          <Widgets today={today} />
        </div>
        <div className="order-3 empty:hidden lg:order-none">
          <Plan today={today} />
        </div>
        <div className="order-6 lg:order-none">
          <HeadlinesWidget />
        </div>
      </div>
    </div>
  );
}

/** Hoy y los 6 días siguientes, con un punto por entrega (su color) y uno
 *  azul si hay eventos. Tocar un día enseña su agenda. */
function DayStrip({ today, offset, onPick }: { today: Date; offset: number; onPick: (n: number) => void }) {
  const end = addDays(today, 7);
  const { data: events = [] } = useEvents(today, end);
  const { data: tasks = [] } = useTasks();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));

  return (
    <div className="grid grid-cols-7 gap-1" role="group" aria-label="Próximos 7 días">
      {days.map((d, i) => {
        const entregas = entregasOn(tasks, d);
        const hasEvents = events.some((e) => e.startDate < addDays(d, 1) && e.endDate > d);
        const picked = i === offset;
        return (
          <button
            key={isoDate(d)}
            onClick={() => onPick(i)}
            aria-pressed={picked}
            aria-label={`${WEEKDAYS[d.getDay()]} ${d.getDate()}${entregas.length ? `, ${entregas.length} entregas` : ""}`}
            className="flex flex-col items-center gap-1 rounded-2xl py-1.5 transition-colors active:bg-fill pointer-fine:hover:bg-fill/60"
          >
            <span className="text-[12px] font-medium text-muted">{LETTERS[d.getDay()]}</span>
            <span
              className={cn(
                "grid size-9 place-items-center rounded-full text-[17px] font-semibold tabular-nums transition-colors",
                picked ? "bg-accent text-white" : i === 0 ? "text-accent" : "text-ink",
              )}
            >
              {d.getDate()}
            </span>
            <span className="flex h-1.5 gap-0.5">
              {entregas.slice(0, 3).map((t) => (
                <span key={t.id} data-task-color={t.color} className="size-1.5 rounded-full bg-[var(--tc-solid)]" />
              ))}
              {hasEvents && <span className="size-1.5 rounded-full bg-event" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Tile({ children, className, ...rest }: { children: ReactNode; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      className={cn(
        "flex min-w-0 flex-col rounded-3xl bg-surface p-4 text-left shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition active:scale-[0.98]",
        className,
      )}
    >
      {children}
    </button>
  );
}

function Widgets({ today }: { today: Date }) {
  const setView = useUI((s) => s.setView);
  const { data } = useHabits(isoDate(startOfWeek(today)));
  const habits = data?.habits ?? [];
  const closed = habits.filter((h) => h.days.length >= h.goal).length;
  const steps = data?.steps[isoDate(today)] ?? 0;
  const goal = data?.steps_goal ?? 10_000;
  const stepsColor = habits.find((h) => h.ask === "health")?.color ?? "green";

  return (
    <div className="grid grid-cols-2 gap-3">
      <NextEntrega today={today} />
      <Tile onClick={() => setView("habits")} aria-label={`Hábitos: ${closed} de ${habits.length} anillos cerrados`} className="items-center gap-2">
        <Rings habits={habits} size={76} />
        <span className="text-[13px] font-medium tabular-nums text-muted">
          {habits.length ? `${closed} de ${habits.length} cerrados` : "Hábitos"}
        </span>
      </Tile>
      <Tile onClick={() => setView("habits")} data-task-color={stepsColor} aria-label={`Pasos de hoy: ${thousands(steps)}`} className="justify-between">
        <span className="text-[13px] font-medium text-muted">Pasos</span>
        <span className="text-[26px] font-bold leading-tight tabular-nums text-ink">{thousands(steps)}</span>
        <span className="flex items-center gap-2 text-[13px] font-medium tabular-nums text-muted">
          <ProgressRing size={22} stroke={4} progress={Math.min(steps / goal, 1)} />
          de {thousands(goal)}
        </span>
      </Tile>
    </div>
  );
}

/** La entrega más cercana con su cuenta atrás; tocarla abre su menú. */
function NextEntrega({ today }: { today: Date }) {
  const openEntrega = useUI((s) => s.openEntrega);
  const { data: tasks = [] } = useTasks();
  const iso = isoDate(today);
  const next = tasks
    .filter((t) => t.due_date && t.due_date >= iso)
    .sort((a, b) => `${a.due_date}${a.due_time ?? ""}`.localeCompare(`${b.due_date}${b.due_time ?? ""}`))[0];

  if (!next) {
    return (
      <div className="col-span-2 rounded-3xl bg-surface p-4 text-[15px] text-muted shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        Ninguna entrega a la vista.
      </div>
    );
  }
  const due = new Date(`${next.due_date}T00:00:00`);
  const days = Math.round((due.getTime() - today.getTime()) / 864e5);
  const left = days === 0 ? "Hoy" : days === 1 ? "Mañana" : `${days} días`;
  const time = next.due_time ? `hasta las ${next.due_time}` : "";
  // Hoy y mañana ya lo dice la cuenta atrás: solo la hora.
  const when = days <= 1 ? time : `${WEEKDAYS[due.getDay()]} ${due.getDate()} ${MONTHS[due.getMonth()]}${time && `, ${time}`}`;

  return (
    <Tile
      data-task-color={next.color}
      onClick={(e) => openEntrega({ id: next.id, anchor: anchorOf(e.currentTarget) })}
      className="col-span-2 bg-[var(--tc-soft)] shadow-none"
    >
      <span className="text-[13px] font-semibold text-[var(--tc)]">Próxima entrega</span>
      <span className="mt-0.5 truncate text-[17px] font-semibold text-ink">{next.title}</span>
      <span className="mt-1 flex items-baseline justify-between gap-3">
        <span className="truncate text-[13px] text-muted first-letter:uppercase">{when}</span>
        <span className="shrink-0 text-[26px] font-bold leading-none tabular-nums text-[var(--tc)]">{left}</span>
      </span>
    </Tile>
  );
}

/** El plan de la mañana (el aviso de hoy), también aquí y no solo en la campana. */
function Plan({ today }: { today: Date }) {
  const { data } = useQuery({ queryKey: ["notices"], queryFn: api.notices });
  const plan = data?.items.find((n) => n.kind === "morning" && n.day === isoDate(today));
  if (!plan) return null;
  return (
    <section className="section">
      <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted">Tu plan de hoy</h2>
      <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{plan.body}</p>
    </section>
  );
}
