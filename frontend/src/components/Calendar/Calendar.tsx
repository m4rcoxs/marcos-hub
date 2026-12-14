import { AnimatePresence, motion, useReducedMotion, type PanInfo } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { useEvents } from "../../hooks/useEvents";
import { useTasks } from "../../hooks/useTasks";
import {
  addDays,
  addMonths,
  fmtLongDate,
  fmtShortDate,
  fmtWeekday,
  fmtMonth,
  fmtRange,
  isoDate,
  sameDay,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "../../lib/dates";
import { cn } from "../../lib/cn";
import { anchorOf, useUI, type Anchor, type CalendarMode } from "../../stores/uiStore";
import { DateWheels } from "../DateWheels";
import { ChevronLeft, ChevronRight, PlusIcon } from "../icons";
import { DayView } from "./DayView";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";
import { Popover } from "../Popover";
import { Segmented } from "../Segmented";

const MODES: { value: CalendarMode; label: string }[] = [
  { value: "day", label: "Día" },
  { value: "week", label: "Semana" },
  { value: "month", label: "Mes" },
];

// Deslizar para cambiar de día/semana/mes: cuenta dónde ACABARÍA el gesto
// con su inercia, no solo dónde se suelta el dedo (un toque rápido basta).
const SWIPE_DISTANCE = 70;
const project = (velocity: number, deceleration = 0.99) => ((velocity / 1000) * deceleration) / (1 - deceleration);
const isTouch = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;

/** El calendario solo MUESTRA: los eventos vienen de iCloud y se gestionan
 *  en la app Calendario. Lo propio del HUB son las tareas, en naranja. */
export function Calendar({ widget = false }: { widget?: boolean }) {
  const { calendarMode, setCalendarMode, cursorDate, setCursorDate, openEntrega, setView } = useUI();
  // De widget en Inicio, siempre el mes; abrir un día lleva al calendario de Escolar.
  const mode = widget ? "month" : calendarMode;
  // El menú de una entrega sale del elemento que se ha pulsado.
  const openEntregaById = (id: number, from: Element) => openEntrega({ id, anchor: anchorOf(from) });
  const reduceMotion = useReducedMotion();
  // Hacia dónde se navegó por última vez: de ahí entra el contenido nuevo.
  const direction = useRef(0);
  // Ruedas para saltar a otra fecha, abiertas desde el título.
  const [jump, setJump] = useState<Anchor | null>(null);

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
  const { data: tasks = [] } = useTasks();

  const move = (step: 1 | -1) => {
    direction.current = step;
    setCursorDate(
      mode === "month" ? addMonths(cursorDate, step) : addDays(cursorDate, step * (mode === "day" ? 1 : 7)),
    );
  };
  const goToday = () => {
    direction.current = Math.sign(+startOfDay(new Date()) - +startOfDay(cursorDate));
    setCursorDate(new Date());
  };
  const onDragEnd = (_e: unknown, info: PanInfo) => {
    const landing = info.offset.x + project(info.velocity.x);
    if (landing < -SWIPE_DISTANCE) move(1);
    else if (landing > SWIPE_DISTANCE) move(-1);
  };

  const isToday = mode === "week" ? sameDay(startOfWeek(new Date()), rangeStart) : sameDay(cursorDate, new Date());
  // En el móvil, más corto para que quepa junto a las flechas: el día como
  // "Mié 14 oct" y el mes sin "de" ("Diciembre 2026"; con él se cortaba).
  const shortTitle =
    mode === "day"
      ? `${fmtWeekday(cursorDate)} ${fmtShortDate(cursorDate)}`
      : mode === "month"
        ? fmtMonth(cursorDate).replace(" de ", " ")
        : null;
  const title =
    mode === "day"
      ? fmtLongDate(cursorDate)
      : mode === "week"
        ? fmtRange(rangeStart, addDays(rangeEnd, -1))
        : fmtMonth(cursorDate);
  const openDay = (d: Date) => {
    direction.current = 0;
    setCursorDate(d);
    setCalendarMode("day");
    if (widget) setView("school");
  };
  // Cambia al pasar de página (otro día, semana o mes), no al elegir un día del mes.
  const pageKey = `${mode}-${rangeStart.getTime()}`;
  const enterFrom = (dir: number) => (reduceMotion ? { opacity: 0 } : { opacity: 0, x: dir * 48 });

  return (
    <section className={cn(widget ? "widget isolate" : "section", "relative flex min-h-0 flex-col overflow-hidden")}>
      {/* Dos filas fijas, como en Calendario de iOS: título y flechas arriba,
          y el selector de vista debajo a todo lo ancho. Nada cambia de sitio
          al pasar de una vista a otra, por largo que sea el título. */}
      <header className="mb-4 space-y-3">
        <div className="flex items-center gap-2">
          {/* Pulsar el título abre las ruedas de fecha para saltar lejos de un golpe. */}
          <h2 className="flex min-w-0 flex-1">
            <button
              onClick={(e) => setJump(anchorOf(e.currentTarget))}
              aria-haspopup="dialog"
              aria-expanded={!!jump}
              className="-ml-1 flex min-h-8 min-w-0 items-center gap-1 rounded-lg px-1 text-left text-[17px] font-semibold text-ink active:opacity-60 pointer-fine:hover:bg-fill/70"
            >
              <span className="truncate">
                {shortTitle ? (
                  <>
                    <span className="sm:hidden">{shortTitle}</span>
                    <span className="max-sm:hidden">{title}</span>
                  </>
                ) : (
                  title
                )}
              </span>
              <ChevronRight
                width={15}
                height={15}
                className={cn("shrink-0 text-accent transition-transform duration-200", jump && "rotate-90")}
              />
            </button>
          </h2>
          <AnimatePresence>
            {jump && (
              <Popover portal anchor={jump} onClose={() => setJump(null)} label="Ir a una fecha" width={300}>
                <DateWheels
                  value={cursorDate}
                  onChange={(d) => {
                    direction.current = 0;
                    setCursorDate(d);
                  }}
                />
                <div className="flex justify-between border-t border-line/80 px-4 py-2 text-[15px]">
                  <button onClick={goToday} disabled={isToday} className="min-h-9 text-accent active:opacity-60 disabled:text-faint">
                    Hoy
                  </button>
                  <button onClick={() => setJump(null)} className="min-h-9 font-semibold text-accent active:opacity-60">
                    Listo
                  </button>
                </div>
              </Popover>
            )}
          </AnimatePresence>

          <div className="flex shrink-0 items-center text-accent">
            <button
              aria-label="Anterior"
              onClick={() => move(-1)}
              className="grid size-8 place-items-center rounded-full hover:bg-fill active:opacity-60"
            >
              <ChevronLeft />
            </button>
            <button
              onClick={goToday}
              disabled={isToday}
              className="rounded-full px-2 py-1 text-[15px] active:opacity-60 disabled:text-faint"
            >
              Hoy
            </button>
            <button
              aria-label="Siguiente"
              onClick={() => move(1)}
              className="grid size-8 place-items-center rounded-full hover:bg-fill active:opacity-60"
            >
              <ChevronRight />
            </button>
            {/* Nueva entrega para el día que se está mirando */}
            <button
              aria-label="Nueva entrega"
              title="Nueva entrega"
              onClick={(e) =>
                openEntrega({
                  date: isoDate(mode === "week" ? new Date() : cursorDate),
                  anchor: anchorOf(e.currentTarget),
                })
              }
              className="ml-1 grid size-8 place-items-center rounded-full bg-fill active:opacity-60"
            >
              <PlusIcon width={18} height={18} />
            </button>
          </div>
        </div>

        {!widget && <Segmented
          stretch
          label="Vista del calendario"
          options={MODES}
          value={mode}
          onChange={(next) => {
            direction.current = 0;
            setCalendarMode(next);
          }}
        />}
      </header>

      {error ? (
        <p className="text-sm text-muted">No se pudo cargar el calendario: {(error as Error).message}</p>
      ) : (
        <AnimatePresence mode="popLayout" initial={false} custom={direction.current}>
          <motion.div
            key={pageKey}
            custom={direction.current}
            variants={{
              enter: enterFrom,
              center: { opacity: 1, x: 0 },
              exit: (dir: number) => enterFrom(-dir),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: "spring", bounce: 0, duration: 0.35 }}
            // En pantallas táctiles el contenido sigue al dedo en horizontal;
            // el desplazamiento vertical (las horas, la página) sigue siendo nativo.
            drag={isTouch ? "x" : false}
            dragDirectionLock
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.3}
            onDragEnd={onDragEnd}
            style={{ touchAction: "pan-y" }}
          >
            {mode === "day" ? (
              <DayView
                day={rangeStart}
                events={events}
                tasks={tasks}
                loading={isLoading}
                onOpenEntrega={openEntregaById}
              />
            ) : mode === "week" ? (
              <WeekView
                weekStart={rangeStart}
                events={events}
                tasks={tasks}
                onPickDay={openDay}
                onOpenEntrega={openEntregaById}
              />
            ) : (
              <MonthView
                gridStart={rangeStart}
                selected={cursorDate}
                events={events}
                tasks={tasks}
                onSelect={setCursorDate}
                onOpenDay={openDay}
                onOpenEntrega={openEntregaById}
                compact={widget}
              />
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </section>
  );
}
