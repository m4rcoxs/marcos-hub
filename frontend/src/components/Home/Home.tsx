import type { ReactNode } from "react";
import { useHabits } from "../../hooks/useHabits";
import { useNews } from "../../hooks/useNews";
import { useTasks } from "../../hooks/useTasks";
import { useToday } from "../../hooks/useToday";
import { cn } from "../../lib/cn";
import { isoDate, startOfWeek } from "../../lib/dates";
import { anchorOf, useUI } from "../../stores/uiStore";
import { Calendar } from "../Calendar/Calendar";
import { Upcoming } from "../Calendar/Upcoming";
import { Rings } from "../Habits/Rings";
import { TodoList } from "../TodoList/TodoList";

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

/** Inicio: el mes entero a la izquierda (Marcos: "tenía todo de un
 *  vistazo") y, a la derecha, los widgets (la próxima entrega con su cuenta
 *  atrás, los anillos y una noticia), lo próximo y las tareas. En el móvil,
 *  primero la columna de la derecha. */
export function Home() {
  const today = useToday();
  return (
    <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-12">
      <div className="order-2 lg:order-1">
        <Calendar />
      </div>
      <div className="order-1 space-y-10 lg:order-2">
        <Widgets today={today} />
        <Upcoming />
        <TodoList />
      </div>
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
  const { data: news } = useNews();
  const headline = news?.items[0];

  return (
    <div className="grid grid-cols-2 gap-3">
      <NextEntrega today={today} />
      <Tile onClick={() => setView("habits")} aria-label={`Hábitos: ${closed} de ${habits.length} anillos cerrados`} className="items-center gap-2">
        <Rings habits={habits} size={76} />
        <span className="text-[13px] font-medium tabular-nums text-muted">
          {habits.length ? `${closed} de ${habits.length} cerrados` : "Hábitos"}
        </span>
      </Tile>
      <Tile onClick={() => setView("news")} aria-label="Abrir Noticias" className="gap-1">
        <span className="text-[13px] font-medium text-muted">Noticias</span>
        {headline ? (
          <>
            <span className="truncate text-[12px] font-semibold uppercase tracking-wide text-accent">{headline.category}</span>
            <span className="line-clamp-3 text-[15px] font-medium leading-snug text-ink">{headline.title}</span>
          </>
        ) : (
          <span className="text-[15px] text-muted">Aún no hay titulares.</span>
        )}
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
