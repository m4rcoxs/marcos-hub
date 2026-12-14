import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useHabits } from "../../hooks/useHabits";
import { useNews } from "../../hooks/useNews";
import { useTasks } from "../../hooks/useTasks";
import { useToday } from "../../hooks/useToday";
import { api } from "../../lib/api";
import { cn } from "../../lib/cn";
import { fmtTime, isoDate, startOfWeek } from "../../lib/dates";
import { anchorOf, useUI, type View } from "../../stores/uiStore";
import { AreaIcon } from "../Menu/Menu";
import { Calendar } from "../Calendar/Calendar";
import { Rings } from "../Habits/Rings";
import { SparkleIcon } from "../icons";
import { NewsPhoto } from "../News/NewsPhoto";
import { TodoList } from "../TodoList/TodoList";

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

/** Inicio: todo son widgets, como la pantalla de inicio del iPhone (lo
 *  eligió Marcos). El mes entero, compacto, con un punto por entrega y lo del
 *  día tocado debajo; la próxima entrega, los anillos, una noticia y las
 *  tareas. En pantallas anchas, el mes a la izquierda. */
export function Home() {
  const today = useToday();
  return (
    <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:grid-rows-[auto_auto_1fr] lg:gap-4">
      <div className="order-2 lg:order-1 lg:row-span-3">
        <Calendar widget />
      </div>
      <div className="order-1 flex flex-col gap-3 lg:order-2 lg:gap-4">
        <NextEntrega today={today} />
        <WhatNow />
      </div>
      <div className="order-3">
        <Widgets today={today} />
      </div>
      <div className="widget order-4">
        <TodoList />
      </div>
    </div>
  );
}

function Tile({ children, className, ...rest }: { children: ReactNode; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...rest} className={cn("widget flex min-w-0 flex-col text-left transition active:scale-[0.98]", className)}>
      {children}
    </button>
  );
}

/** Cabecera de un widget: el icono de su área, en su color, y el nombre. */
function Label({ view, children }: { view: View; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 self-stretch text-[13px] font-semibold text-muted">
      <AreaIcon view={view} size="sm" />
      {children}
    </span>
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
      <Tile onClick={() => setView("habits")} aria-label={`Hábitos: ${closed} de ${habits.length} anillos cerrados`} className="items-center gap-2">
        <Label view="habits">Hábitos</Label>
        <Rings habits={habits} size={76} />
        <span className="text-[13px] font-medium tabular-nums text-muted">
          {habits.length ? `${closed} de ${habits.length} cerrados` : "Sin hábitos"}
        </span>
      </Tile>
      <Tile onClick={() => setView("news")} aria-label="Abrir Noticias" className="gap-1">
        <Label view="news">Noticias</Label>
        {headline ? (
          <>
            {/* La foto, pequeña y arriba: el titular sigue leyéndose entero. */}
            <NewsPhoto src={headline.image} className="my-1 aspect-[16/9] w-full rounded-xl" />
            <span className="truncate text-[12px] font-semibold uppercase tracking-wide text-accent">{headline.category}</span>
            <span className={cn("text-[15px] font-medium leading-snug text-ink", headline.image ? "line-clamp-2" : "line-clamp-3")}>
              {headline.title}
            </span>
          </>
        ) : (
          <span className="text-[15px] text-muted">Aún no hay titulares.</span>
        )}
      </Tile>
    </div>
  );
}

/** «¿Qué hago ahora?»: la IA mira entregas, exámenes, notas y tareas y dice
 *  en una o dos frases qué toca ya (lo pidió Marcos: que la IA trabaje dentro
 *  de la app sin tener que hablarle). Solo pregunta al tocarlo; la respuesta
 *  se queda mientras la app esté abierta, con la hora a la que se dio. */
function WhatNow() {
  const { data, isFetching, isError, dataUpdatedAt, refetch } = useQuery({
    queryKey: ["now"],
    queryFn: api.whatNow,
    enabled: false,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: false,
  });
  return (
    <Tile onClick={() => !isFetching && refetch()} aria-busy={isFetching} className="gap-1.5">
      <span className="flex items-center gap-1.5 self-stretch text-[13px] font-semibold text-muted">
        <span aria-hidden className="grid size-5 place-items-center rounded-[5px] bg-accent text-white">
          <SparkleIcon width={14} height={14} />
        </span>
        ¿Qué hago ahora?
        {data && !isFetching && (
          <span className="ml-auto font-medium tabular-nums text-faint">{fmtTime(new Date(dataUpdatedAt))}</span>
        )}
      </span>
      {isFetching ? (
        <span className="animate-pulse text-[15px] text-muted">Mirando lo que tienes…</span>
      ) : isError ? (
        <span className="text-[15px] text-muted">No he podido mirarlo. Toca para probar otra vez.</span>
      ) : data ? (
        <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[15px] leading-snug text-ink">
          {data.text}
        </motion.span>
      ) : (
        <span className="text-[15px] text-muted">Toca y te digo qué te conviene hacer ya.</span>
      )}
    </Tile>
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
      <div className="widget text-[15px] text-muted">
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
      className="w-full bg-[var(--tc-soft)] shadow-none"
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
