import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useHabitActions, useHabits } from "../../hooks/useHabits";
import { useToday } from "../../hooks/useToday";
import { cn } from "../../lib/cn";
import { addDays, fmtRange, isoDate, sameDay, startOfWeek } from "../../lib/dates";
import { TASK_COLORS } from "../../lib/taskDays";
import type { Habit, HabitAsk } from "../../lib/types";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { CheckIcon, ChevronLeft, ChevronRight, TrashIcon, XIcon } from "../icons";
import { Popover, useConfirmDelete } from "../Popover";
import { Segmented } from "../Segmented";
import { SkeletonRows } from "../Splash";
import { DECIDE, SwipeBackdrop, useSwipeActions } from "../Swipe";
import { ColorDots } from "../TodoList/ColorDots";

const LETTERS = ["L", "M", "X", "J", "V", "S", "D"];
const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const ASKS: { value: Exclude<HabitAsk, "health">; label: string }[] = [
  { value: "morning", label: "Mañana" },
  { value: "evening", label: "Noche" },
];
const GOALS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: String(n) }));

const spring = { type: "spring", bounce: 0, duration: 0.9 } as const;
const progressOf = (h: Habit) => Math.min(h.days.length / h.goal, 1);
/** 8432 → "8.432" (toLocaleString no separa los miles de 4 cifras en español). */
const thousands = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Hábitos: cada uno es un anillo, como los de Actividad del Apple Watch, que
 *  se cierra al cumplirlo los días de su objetivo en la semana. Debajo, la
 *  lista para marcar los días. Telegram pregunta lo mismo en el check-in y los
 *  pasos los marca solo un atajo del iPhone, así que se rellena solo. */
export function HabitsView() {
  const today = useToday();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(today));
  const week = isoDate(weekStart);
  const { data, isLoading } = useHabits(week);
  const actions = useHabitActions(week);
  const confirmDelete = useConfirmDelete();
  const [menu, setMenu] = useState<{ id: number; anchor: Anchor } | null>(null);
  const [name, setName] = useState("");

  const current = startOfWeek(today);
  const isCurrent = sameDay(weekStart, current);
  const weeksAgo = Math.round((current.getTime() - weekStart.getTime()) / (7 * 864e5));
  const title = isCurrent ? "Esta semana" : weeksAgo === 1 ? "La semana pasada" : fmtRange(weekStart, addDays(weekStart, 6));
  const habits = data?.habits ?? [];
  const menuHabit = menu && habits.find((h) => h.id === menu.id);
  const stepsHabit = habits.find((h) => h.ask === "health");
  const swipe = useWeekSwipe((step) => setWeekStart((start) => addDays(start, step * 7)), !isCurrent);

  const askDelete = (habit: Habit, from: Element) =>
    confirmDelete.ask(from, {
      title: `¿Eliminar «${habit.name}»?`,
      message: "Se borrarán también los días que llevas marcados.",
      onConfirm: () => actions.remove.mutate(habit.id),
    });

  return (
    <div ref={swipe.ref} className="mx-auto max-w-4xl overflow-x-clip">
      <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">
        Hábitos · {fmtRange(weekStart, addDays(weekStart, 6))}
      </p>
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="text-[34px] font-bold leading-tight tracking-tight text-ink">{title}</h1>
        <div className="flex shrink-0 items-center gap-1">
          {!isCurrent && (
            <button
              onClick={() => setWeekStart(current)}
              className="mr-1 rounded-full bg-fill px-3 py-1.5 text-[15px] font-medium text-accent active:opacity-60"
            >
              Hoy
            </button>
          )}
          <button
            onClick={() => setWeekStart(addDays(weekStart, -7))}
            aria-label="Semana anterior"
            className="grid size-11 place-items-center rounded-full text-accent active:bg-fill pointer-fine:hover:bg-fill/70"
          >
            <ChevronLeft width={22} height={22} />
          </button>
          <button
            onClick={() => setWeekStart(addDays(weekStart, 7))}
            disabled={isCurrent}
            aria-label="Semana siguiente"
            className="grid size-11 place-items-center rounded-full text-accent active:bg-fill disabled:text-faint pointer-fine:hover:bg-fill/70 disabled:hover:bg-transparent"
          >
            <ChevronRight width={22} height={22} />
          </button>
        </div>
      </div>

      <motion.div style={{ x: swipe.x }}>
      {data && (stepsHabit || Object.keys(data.steps).length > 0) ? (
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-2">
          <RingsCard habits={habits} loading={isLoading} />
          <StepsCard
            steps={data.steps}
            goal={data.steps_goal}
            color={stepsHabit?.color ?? "green"}
            weekStart={weekStart}
            today={today}
          />
        </div>
      ) : (
        <RingsCard habits={habits} loading={isLoading} />
      )}

      <section className="section mt-10">
        <h2 className="mb-1 text-[20px] font-bold tracking-tight text-ink">Tus hábitos</h2>
        {isLoading && <SkeletonRows />}
        {!isLoading && habits.length === 0 && (
          <p className="py-6 text-center text-[15px] text-muted">Añade un hábito para empezar a cerrar anillos.</p>
        )}
        {habits.length > 0 && (
          <ul data-no-week-swipe className="divide-y divide-line">
            {habits.map((habit) => (
              <HabitRow
                key={habit.id}
                habit={habit}
                weekStart={weekStart}
                today={today}
                current={isCurrent}
                onToggle={(day, done) => actions.toggleDay.mutate({ id: habit.id, day, done })}
                onOpen={(from) => setMenu({ id: habit.id, anchor: anchorOf(from) })}
                onDelete={(from) => askDelete(habit, from)}
              />
            ))}
          </ul>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            // Un color que aún no tenga ningún otro, para que cada anillo se distinga.
            const used = new Set(habits.map((h) => h.color));
            const color = TASK_COLORS.find((c) => !used.has(c.value))?.value ?? "green";
            actions.add.mutate({ name: name.trim(), color, goal: 5 });
            setName("");
          }}
          className={cn("flex items-center gap-3 px-1 pt-3", habits.length > 0 && "border-t border-line")}
        >
          <span className="grid size-[22px] shrink-0 place-items-center text-2xl font-light leading-none text-accent">
            +
          </span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Añadir hábito"
            enterKeyHint="done"
            maxLength={120}
            className="w-full bg-transparent py-1.5 text-[15px] text-ink outline-none placeholder:text-muted"
          />
          {name.trim() && (
            <button type="submit" className="text-[15px] font-semibold text-accent active:opacity-60">
              Añadir
            </button>
          )}
        </form>
      </section>
      </motion.div>

      <AnimatePresence>
        {menu && menuHabit && (
          <Popover key={menu.id} anchor={menu.anchor} onClose={() => setMenu(null)} label={menuHabit.name}>
            <HabitMenu
              habit={menuHabit}
              onChange={(changes) => actions.edit.mutate({ id: menuHabit.id, ...changes })}
              onDelete={(from) => {
                askDelete(menuHabit, from);
                setMenu(null);
              }}
            />
          </Popover>
        )}
      </AnimatePresence>
      {confirmDelete.dialog}
    </div>
  );
}

// ── Deslizar entre semanas ──────────────────────────────────────────
/** Lo que hay que deslizar para cambiar de semana (o menos, si es rápido). */
const WEEK_SWIPE = 70;

/** Cambiar de semana deslizando a los lados (móvil y iPad), como en el
 *  Calendario del iPhone: hacia la derecha, la anterior; hacia la izquierda,
 *  la siguiente (la actual no tiene siguiente: cede un poco y vuelve). Igual
 *  que las filas de `Swipe.tsx`, va a mano con los eventos de toque y solo
 *  cuenta si el gesto empieza en horizontal. En la lista de hábitos
 *  (`data-no-week-swipe`) no, que allí deslizar es borrar. */
function useWeekSwipe(onChange: (step: -1 | 1) => void, canNext: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const reduceMotion = useReducedMotion();
  const latest = useRef({ onChange, canNext, reduceMotion });
  latest.current = { onChange, canNext, reduceMotion };

  useEffect(() => {
    const page = ref.current;
    if (!page) return;
    let start: { x: number; y: number; t: number } | null = null;
    let swiping: boolean | null = null; // null = aún sin decidir
    const settle = { type: "spring", bounce: 0, duration: 0.35 } as const;

    const onStart = (e: TouchEvent) => {
      const target = e.target as Element;
      const editingField = target instanceof HTMLInputElement && target === document.activeElement;
      if (e.touches.length !== 1 || editingField || target.closest("[data-no-week-swipe]")) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp };
      swiping = null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (swiping === null) {
        if (Math.abs(dx) < DECIDE && Math.abs(dy) < DECIDE) return;
        swiping = Math.abs(dx) > Math.abs(dy);
      }
      if (!swiping) return;
      e.preventDefault(); // mientras se desliza, la página no hace scroll
      x.set(dx < 0 && !latest.current.canNext ? dx * 0.2 : dx);
    };
    const onEnd = (e: TouchEvent) => {
      if (swiping && start) {
        const dx = x.get();
        const step = dx > 0 ? -1 : 1;
        const far = Math.abs(dx) > WEEK_SWIPE || (Math.abs(dx) > 30 && e.timeStamp - start.t < 250);
        if (far && (step === -1 || latest.current.canNext)) {
          if (latest.current.reduceMotion) {
            x.set(0);
            latest.current.onChange(step);
          } else {
            // La semana se va por un lado y la nueva entra por el otro.
            const width = page.clientWidth;
            animate(x, -step * width, { duration: 0.16, ease: "easeIn" }).then(() => {
              latest.current.onChange(step);
              x.set(step * width);
              animate(x, 0, settle);
            });
          }
        } else {
          animate(x, 0, latest.current.reduceMotion ? { duration: 0 } : settle);
        }
      }
      start = null;
      swiping = null;
    };

    page.addEventListener("touchstart", onStart, { passive: true });
    page.addEventListener("touchmove", onMove, { passive: false });
    page.addEventListener("touchend", onEnd);
    page.addEventListener("touchcancel", onEnd);
    return () => {
      page.removeEventListener("touchstart", onStart);
      page.removeEventListener("touchmove", onMove);
      page.removeEventListener("touchend", onEnd);
      page.removeEventListener("touchcancel", onEnd);
    };
  }, [x]);

  return { ref, x };
}

// ── Anillos ─────────────────────────────────────────────────────────
/** Anillos concéntricos, el primer hábito por fuera. La pista es el mismo
 *  color, tenue; el progreso entra girando desde arriba. */
function Rings({ habits, size, stroke: fixed }: { habits: Habit[]; size: number; stroke?: number }) {
  const reduceMotion = useReducedMotion();
  const R = size / 2;
  const gap = fixed ? 0 : 2.5;
  // Grosor para que quepan todos dejando un hueco en el centro.
  const stroke = fixed ?? Math.max(6, Math.min(18, (R * 0.84) / Math.max(habits.length, 1) - gap));

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      {habits.map((h, i) => {
        const r = R - stroke / 2 - i * (stroke + gap);
        if (r < stroke / 2) return null;
        const progress = progressOf(h);
        return (
          <g key={h.id} data-task-color={h.color} transform={`rotate(-90 ${R} ${R})`}>
            <circle cx={R} cy={R} r={r} fill="none" stroke="var(--tc-solid)" strokeOpacity={0.2} strokeWidth={stroke} />
            <motion.circle
              cx={R}
              cy={R}
              r={r}
              fill="none"
              stroke="var(--tc-solid)"
              strokeWidth={stroke}
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: progress, opacity: progress > 0 ? 1 : 0 }}
              transition={reduceMotion ? { duration: 0 } : spring}
            />
          </g>
        );
      })}
    </svg>
  );
}

function RingsCard({ habits, loading }: { habits: Habit[]; loading: boolean }) {
  const closed = habits.filter((h) => h.days.length >= h.goal).length;
  return (
    <section className="section">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[20px] font-bold tracking-tight text-ink">Anillos</h2>
        {habits.length > 0 && (
          <span className="text-[13px] font-medium tabular-nums text-muted">
            {closed} de {habits.length} cerrados
          </span>
        )}
      </div>
      {loading ? (
        <SkeletonRows />
      ) : habits.length === 0 ? (
        <p className="py-6 text-center text-[15px] text-muted">Sin hábitos todavía.</p>
      ) : (
        <div className="flex items-center gap-5">
          <Rings habits={habits} size={148} />
          <ul className="min-w-0 flex-1 space-y-2.5">
            {habits.map((h) => (
              <li key={h.id} data-task-color={h.color} className="min-w-0">
                <p className="text-[13px] font-medium leading-snug text-ink">{h.name}</p>
                <p className="flex items-center gap-1 text-[15px] font-semibold tabular-nums text-[var(--tc)]">
                  {h.days.length}/{h.goal} días
                  {h.days.length >= h.goal && <CheckIcon width={15} height={15} aria-label="Anillo cerrado" />}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ── Pasos ───────────────────────────────────────────────────────────
/** Un anillo que se llena hasta `progress` (0-1), con la pista tenue debajo. */
function ProgressRing({ size, stroke, progress }: { size: number; stroke: number; progress: number }) {
  const reduceMotion = useReducedMotion();
  const R = size / 2;
  const r = R - stroke / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0">
      <g transform={`rotate(-90 ${R} ${R})`}>
        <circle cx={R} cy={R} r={r} fill="none" stroke="var(--tc-solid)" strokeOpacity={0.2} strokeWidth={stroke} />
        <motion.circle
          cx={R}
          cy={R}
          r={r}
          fill="none"
          stroke="var(--tc-solid)"
          strokeWidth={stroke}
          strokeLinecap="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: progress, opacity: progress > 0 ? 1 : 0 }}
          transition={reduceMotion ? { duration: 0 } : spring}
        />
      </g>
    </svg>
  );
}

/** Los pasos de cada día (los manda el atajo del iPhone desde Salud): un
 *  anillo grande con los del día elegido y, debajo, uno pequeño por día de la
 *  semana. Tocar un día lo enseña arriba. */
function StepsCard({
  steps,
  goal,
  color,
  weekStart,
  today,
}: {
  steps: Record<string, number>;
  goal: number;
  color: string;
  weekStart: Date;
  today: Date;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  // Hoy, o el último día de la semana si es una pasada.
  const fallback = isoDate(days.find((d) => sameDay(d, today)) ?? days[6]);
  const [chosen, setChosen] = useState<string | null>(null);
  const picked = chosen && days.some((d) => isoDate(d) === chosen) ? chosen : fallback;
  const pickedDate = new Date(`${picked}T00:00:00`);
  const value = steps[picked] ?? 0;
  const label = sameDay(pickedDate, today)
    ? "Hoy"
    : `${WEEKDAYS[(pickedDate.getDay() + 6) % 7]} ${pickedDate.getDate()}`;

  return (
    <section className="section" data-task-color={color}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[20px] font-bold tracking-tight text-ink">Pasos</h2>
        <span className="text-[13px] font-medium capitalize text-muted">{label}</span>
      </div>
      <div className="relative mx-auto grid w-fit place-items-center">
        <ProgressRing size={148} stroke={16} progress={Math.min(value / goal, 1)} />
        <div className="absolute inset-0 grid place-content-center text-center">
          <p className="text-[26px] font-bold leading-none tabular-nums text-ink">{thousands(value)}</p>
          <p className="mt-1 text-[13px] font-medium tabular-nums text-muted">de {thousands(goal)}</p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-1" role="group" aria-label="Pasos de la semana">
        {days.map((day, i) => {
          const iso = isoDate(day);
          const n = steps[iso];
          return (
            <button
              key={iso}
              disabled={day > today}
              onClick={() => setChosen(iso)}
              aria-pressed={iso === picked}
              aria-label={`${WEEKDAYS[i]} ${day.getDate()}: ${n ? `${thousands(n)} pasos` : "sin datos"}`}
              className={cn(
                "flex flex-col items-center gap-1 rounded-xl pb-1.5 pt-2 transition-colors disabled:opacity-35",
                iso === picked ? "bg-fill" : "pointer-fine:hover:bg-fill/70",
              )}
            >
              <ProgressRing size={30} stroke={5} progress={Math.min((n ?? 0) / goal, 1)} />
              <span
                className={cn(
                  "text-[12px] tabular-nums",
                  sameDay(day, today) ? "font-bold text-[var(--tc)]" : "font-medium text-muted",
                )}
              >
                {LETTERS[i]}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ── Lista ───────────────────────────────────────────────────────────
function HabitRow({
  habit,
  weekStart,
  today,
  current,
  onToggle,
  onOpen,
  onDelete,
}: {
  habit: Habit;
  weekStart: Date;
  today: Date;
  /** La racha es la de hoy: en semanas pasadas no se enseña. */
  current: boolean;
  onToggle: (day: string, done: boolean) => void;
  onOpen: (from: Element) => void;
  onDelete: (from: Element) => void;
}) {
  // En el móvil, deslizar a la izquierda pide borrarlo (la ✕ sigue para el ordenador).
  const swipe = useSwipeActions<HTMLDivElement>({ onLeft: onDelete });
  const done = new Set(habit.days);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const details = [
    `${habit.days.length} de ${habit.goal} días`,
    current && habit.streak >= 2 && `🔥 ${habit.streak} días seguidos`,
  ].filter(Boolean);

  return (
    // isolate: sin él, Safari no recorta bien la fila mientras se desliza.
    <li className="relative isolate overflow-hidden">
      {swipe.touch && <SwipeBackdrop x={swipe.x} remove className="" />}
      <motion.div
        ref={swipe.ref}
        style={{ x: swipe.x }}
        data-task-color={habit.color}
        className="group relative flex flex-col gap-2.5 bg-surface py-3 sm:flex-row sm:items-center sm:gap-4"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Rings habits={[habit]} size={30} stroke={5} />
          <button onClick={(e) => onOpen(e.currentTarget)} className="min-w-0 flex-1 text-left active:opacity-60">
            <span className="block truncate text-[15px] font-medium text-ink">{habit.name}</span>
            <span className="block truncate text-[13px] tabular-nums text-muted">{details.join(" · ")}</span>
          </button>
          <button
            onClick={(e) => onDelete(e.currentTarget)}
            aria-label={`Borrar ${habit.name}`}
            className="grid w-6 shrink-0 place-items-center text-faint transition hover:text-danger pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus:opacity-100"
          >
            <XIcon width={16} height={16} />
          </button>
        </div>

        {/* Los 7 días: la letra mientras no se cumple, ✓ al cumplirlo. */}
        <div className="grid grid-cols-7 gap-1 sm:flex sm:gap-1.5">
          {days.map((day, i) => {
            const iso = isoDate(day);
            const on = done.has(iso);
            const isToday = sameDay(day, today);
            return (
              <button
                key={iso}
                disabled={day > today}
                onClick={() => onToggle(iso, !on)}
                aria-pressed={on}
                aria-label={`${habit.name}, ${WEEKDAYS[i]} ${day.getDate()}`}
                className="grid h-11 place-items-center disabled:opacity-35 sm:w-9"
              >
                <span
                  className={cn(
                    "grid size-9 place-items-center rounded-full text-[13px] font-semibold transition-colors",
                    on
                      ? "bg-[var(--tc-solid)] text-white"
                      : "bg-[var(--tc-soft)] text-[var(--tc)] pointer-fine:hover:brightness-95",
                    isToday && !on && "ring-2 ring-inset ring-[var(--tc-solid)]",
                  )}
                >
                  {on ? <CheckIcon width={16} height={16} strokeWidth={3} /> : LETTERS[i]}
                </span>
              </button>
            );
          })}
        </div>
      </motion.div>
    </li>
  );
}

/** Menú del hábito, anclado a su nombre: nombre, objetivo, color, cuándo lo
 *  pregunta Telegram y eliminar. */
function HabitMenu({
  habit,
  onChange,
  onDelete,
}: {
  habit: Habit;
  onChange: (changes: Partial<Pick<Habit, "name" | "goal" | "color" | "ask">>) => void;
  onDelete: (from: Element) => void;
}) {
  const [name, setName] = useState(habit.name);
  const commitName = () => {
    const next = name.trim();
    if (next && next !== habit.name) onChange({ name: next });
    else setName(habit.name);
  };

  return (
    <div data-task-color={habit.color} className="divide-y divide-line/80">
      <div className="flex items-center gap-2.5 px-4 py-3">
        <span className="size-2.5 shrink-0 rounded-full bg-[var(--tc-solid)]" />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          aria-label="Nombre del hábito"
          maxLength={120}
          className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-ink outline-none"
        />
      </div>
      <div className="space-y-2 px-4 py-3">
        <p className="text-[16px] text-ink">
          Objetivo <span className="text-muted">· días por semana</span>
        </p>
        <Segmented
          compact
          stretch
          label="Días por semana para cerrar el anillo"
          options={GOALS}
          value={String(habit.goal)}
          onChange={(goal) => onChange({ goal: Number(goal) })}
        />
      </div>
      <div className="flex min-h-11 items-center justify-between gap-3 px-4">
        <span className="text-[16px] text-ink">Color</span>
        <ColorDots label="Color del anillo" value={habit.color} onChange={(color) => onChange({ color })} />
      </div>
      <div className="space-y-2 px-4 py-3">
        {habit.ask === "health" ? (
          <>
            <p className="text-[16px] text-ink">Se marca solo</p>
            <p className="text-[13px] leading-snug text-muted">
              Con 10.000 pasos o más en un día, el atajo del iPhone lo marca con tus pasos de Salud.
            </p>
          </>
        ) : (
          <>
            <p className="text-[16px] text-ink">Te lo pregunto por Telegram</p>
            <Segmented
              stretch
              label="Cuándo lo pregunta Telegram"
              options={ASKS}
              value={habit.ask}
              onChange={(ask) => onChange({ ask })}
            />
          </>
        )}
      </div>
      <button
        onClick={(e) => onDelete(e.currentTarget)}
        className="flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-[16px] text-danger transition-colors active:bg-fill pointer-fine:hover:bg-fill/70"
      >
        Eliminar
        <TrashIcon width={19} height={19} />
      </button>
    </div>
  );
}
