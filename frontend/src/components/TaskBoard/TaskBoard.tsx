import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { useArchivedTasks, useTaskActions, useTasks, stageOf, type Stage } from "../../hooks/useTasks";
import { useToday } from "../../hooks/useToday";
import { cn } from "../../lib/cn";
import { fmtDay, fmtTime, sameDay } from "../../lib/dates";
import type { Task } from "../../lib/types";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { CalendarIcon, CheckIcon, RotateIcon, TrashIcon } from "../icons";
import { Popover, useConfirmDelete } from "../Popover";
import { Segmented } from "../Segmented";
import { SkeletonRows } from "../Splash";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";
import { AddTask } from "../TodoList/AddTask";
import { DateChip } from "../TodoList/DateChip";

const STAGES: { value: Stage; label: string }[] = [
  { value: "todo", label: "Tareas" },
  { value: "doing", label: "En progreso" },
  { value: "done", label: "Hecho" },
];
const TAB_KEY = "hub-board-tab";
const COMPLETE_DELAY_MS = 380;

/** En pantallas anchas (iPad, ordenador) se ven las tres columnas y se
 *  arrastra entre ellas; en el móvil, una columna cada vez. */
const WIDE = "(min-width: 768px)";
function useWide() {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    const query = matchMedia(WIDE);
    const onChange = () => setWide(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return wide;
}

const readTab = (): Stage => {
  try {
    const saved = localStorage.getItem(TAB_KEY);
    if (saved === "todo" || saved === "doing" || saved === "done") return saved;
  } catch {
    /* almacenamiento no disponible */
  }
  return "todo";
};

// Primero la columna bajo el puntero; si no hay ninguna, la que más se solape.
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};

/** Centro de tareas: un kanban con las mismas tareas de la lista "Tareas"
 *  (las que no son entregas). "Hecho" son las completadas HOY: a las 00:00
 *  se vacía sola, y lo hecho sigue en "Tareas completadas". */
export function TaskBoard() {
  const { data: active = [], isLoading } = useTasks();
  const { data: archived = [] } = useArchivedTasks();
  const actions = useTaskActions();
  const confirmDelete = useConfirmDelete();
  const today = useToday();
  const wide = useWide();

  const columns = useMemo(() => {
    const tasks = active.filter((t) => !t.due_date);
    return {
      todo: tasks.filter((t) => !t.in_progress),
      doing: tasks.filter((t) => t.in_progress),
      done: archived.filter(
        (t) => !t.due_date && t.completed_at && sameDay(new Date(`${t.completed_at}Z`), today),
      ),
    } satisfies Record<Stage, Task[]>;
  }, [active, archived, today]);

  const [tab, setTab] = useState<Stage>(readTab);
  const chooseTab = (next: Stage) => {
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      /* almacenamiento no disponible */
    }
  };

  const [menu, setMenu] = useState<{ id: number; anchor: Anchor } | null>(null);
  const all = [...columns.todo, ...columns.doing, ...columns.done];
  const menuTask = menu && all.find((t) => t.id === menu.id);

  const moveTo = (task: Task, to: Stage) => stageOf(task) !== to && actions.stage.mutate({ task, to });
  const askDelete = (task: Task, from: Element) =>
    confirmDelete.ask(from, {
      title: `¿Eliminar «${task.title}»?`,
      onConfirm: () => actions.remove.mutate(task.id),
    });

  // ── Arrastrar entre columnas ──
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // En el iPad, mantener pulsado para arrastrar; deslizar sigue libre.
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  const [dragging, setDragging] = useState<Task | null>(null);
  const onDragStart = ({ active: a }: DragStartEvent) => setDragging(all.find((t) => t.id === a.id) ?? null);
  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    setDragging(null);
    const task = all.find((t) => t.id === a.id);
    if (task && over) moveTo(task, over.id as Stage);
  };

  return (
    <MotionConfig reducedMotion="user">
      <Segmented
        label="Columna"
        options={STAGES.map((s) => ({ ...s, label: `${s.label} ${columns[s.value].length || ""}`.trim() }))}
        value={tab}
        onChange={chooseTab}
        stretch
        className="mb-4 md:hidden"
      />

      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div className="grid items-start gap-4 md:grid-cols-3">
          {STAGES.map(({ value: stage, label }) => (
            <Column
              key={stage}
              stage={stage}
              label={label}
              count={columns[stage].length}
              hidden={!wide && tab !== stage}
              footer={
                stage === "done" && (
                  <p className="px-1 pt-2 text-[12px] text-muted">
                    Se vacía cada noche a las 00:00. Lo hecho sigue en «Tareas completadas».
                  </p>
                )
              }
            >
              {stage === "todo" && <AddTask onAdd={(task) => actions.add.mutate(task)} />}
              {isLoading && stage !== "done" && <SkeletonRows />}
              <ul className="space-y-2 pt-2">
                <AnimatePresence initial={false} mode="popLayout">
                  {columns[stage].map((task) => (
                    <Tile
                      key={task.id}
                      task={task}
                      stage={stage}
                      draggable={wide}
                      ghost={dragging?.id === task.id}
                      onOpen={(el) => setMenu({ id: task.id, anchor: anchorOf(el) })}
                      onAdvance={() => moveTo(task, stage === "done" ? "todo" : "done")}
                      onDelete={(from) => askDelete(task, from)}
                    />
                  ))}
                </AnimatePresence>
              </ul>
              {!isLoading && columns[stage].length === 0 && <Empty stage={stage} />}
            </Column>
          ))}
        </div>

        {/* Lo que va pegado al puntero mientras se arrastra */}
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <div className="scale-[1.03] cursor-grabbing rounded-xl bg-surface shadow-[0_10px_30px_rgb(0_0_0/0.18)]">
              <TileFace task={dragging} stage={stageOf(dragging)} />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <AnimatePresence>
        {menu && menuTask && (
          <TileMenu
            key={menuTask.id}
            task={menuTask}
            anchor={menu.anchor}
            onClose={() => setMenu(null)}
            onMove={(to) => {
              moveTo(menuTask, to);
              setMenu(null);
            }}
            onDelete={(from) => {
              askDelete(menuTask, from);
              setMenu(null);
            }}
          />
        )}
      </AnimatePresence>
      {confirmDelete.dialog}
    </MotionConfig>
  );
}

function Column({
  stage,
  label,
  count,
  hidden,
  footer,
  children,
}: {
  stage: Stage;
  label: string;
  count: number;
  hidden: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn(
        "card !p-3 transition-shadow duration-200 sm:!p-4",
        isOver && "ring-2 ring-accent/50",
        hidden && "hidden",
      )}
    >
      <header className="mb-2 flex items-center gap-2 px-1">
        <StageGlyph stage={stage} small />
        <h2 className="text-[17px] font-semibold text-ink">{label}</h2>
        <span className="ml-auto text-[15px] font-semibold tabular-nums text-muted">{count || ""}</span>
      </header>
      {children}
      {footer}
    </section>
  );
}

function Empty({ stage }: { stage: Stage }) {
  const text = {
    todo: "Nada pendiente",
    doing: "Arrastra aquí lo que estés haciendo",
    done: "Lo que completes hoy aparecerá aquí",
  }[stage];
  return (
    <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-[13px] text-muted">
      {stage === "doing" ? <span className="md:hidden">Pulsa una tarea y elige «Empezar»</span> : null}
      <span className={stage === "doing" ? "max-md:hidden" : undefined}>{text}</span>
    </p>
  );
}

/** El icono de cada columna, el mismo que lleva cada tarea: círculo vacío,
 *  medio lleno (en progreso) y verde con su marca (hecho). */
function StageGlyph({ stage, small }: { stage: Stage; small?: boolean }) {
  const size = small ? "size-[18px]" : "size-[22px]";
  if (stage === "done") {
    return (
      <span className={cn("grid shrink-0 place-items-center rounded-full bg-success text-white", size)}>
        <CheckIcon width={small ? 11 : 13} height={small ? 11 : 13} strokeWidth={3} />
      </span>
    );
  }
  if (stage === "doing") {
    return (
      <svg viewBox="0 0 22 22" className={cn("shrink-0 text-accent", size)} aria-hidden>
        <circle cx="11" cy="11" r="9.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M11 4.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />
      </svg>
    );
  }
  return <span className={cn("block shrink-0 rounded-full border-[1.5px] border-faint", size)} />;
}

interface TileProps {
  task: Task;
  stage: Stage;
  draggable: boolean;
  /** Es la que se está arrastrando: su sitio queda marcado, en tenue. */
  ghost: boolean;
  onOpen: (el: HTMLElement) => void;
  /** El círculo: completar (o, en Hecho, devolverla a Tareas). */
  onAdvance: () => void;
  onDelete: (from: Element) => void;
}

function Tile({ task, stage, draggable, ghost, onOpen, onAdvance, onDelete }: TileProps) {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: task.id, disabled: !draggable });
  const [checking, setChecking] = useState(false);
  const done = stage === "done";

  const advance = () => {
    if (done) return onAdvance();
    if (checking) return;
    setChecking(true); // primero se marca en verde y luego cambia de columna
    setTimeout(onAdvance, COMPLETE_DELAY_MS);
  };
  // En el móvil, como en la lista de tareas: derecha completa, izquierda borra.
  const swipe = useSwipeActions<HTMLDivElement>({
    onRight: done ? undefined : advance,
    onLeft: done ? undefined : (row) => onDelete(row),
  });

  return (
    <motion.li
      ref={setNodeRef}
      layout="position"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: ghost ? 0.35 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.18 } }}
      transition={{ type: "spring", bounce: 0, duration: 0.3 }}
      // isolate: sin él, Safari no recorta bien la fila mientras se desliza.
      className="relative isolate overflow-hidden rounded-xl"
    >
      {swipe.touch && !done && <SwipeBackdrop x={swipe.x} complete remove />}
      <motion.div
        ref={swipe.ref}
        style={{ x: swipe.x }}
        {...attributes}
        {...listeners}
        className={cn(
          "relative touch-manipulation [-webkit-touch-callout:none]",
          draggable && "cursor-grab active:cursor-grabbing",
          swipe.touch && "select-none",
        )}
      >
        <TileFace
          task={task}
          stage={checking ? "done" : stage}
          onGlyph={advance}
          onOpen={(e) => onOpen(e.currentTarget)}
        />
      </motion.div>
    </motion.li>
  );
}

/** Lo que se ve de una tarea (también la copia que se arrastra). */
function TileFace({
  task,
  stage,
  onGlyph,
  onOpen,
}: {
  task: Task;
  stage: Stage;
  onGlyph?: () => void;
  onOpen?: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const done = stage === "done";
  const completedAt = task.completed_at && new Date(`${task.completed_at}Z`);
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors duration-300",
        done ? "bg-success-soft" : "bg-fill/60",
      )}
    >
      <button
        onClick={onGlyph}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={done ? "Devolver a Tareas" : "Completar tarea"}
        title={done ? "Devolver a Tareas" : "Completar"}
        className="-m-1 mt-px rounded-full p-1 active:opacity-60"
      >
        <StageGlyph stage={stage} />
      </button>
      <button onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span
          className={cn(
            "block break-words text-[15px] leading-snug transition-colors duration-300",
            done ? "text-muted line-through decoration-muted/60" : "text-ink",
          )}
        >
          {task.title}
        </span>
        {done && completedAt ? (
          <span className="mt-0.5 block text-[12px] tabular-nums text-success">Hecha a las {fmtTime(completedAt)}</span>
        ) : (
          task.planned_date && (
            <span className="mt-0.5 flex items-center gap-1 text-[12px] text-muted">
              <CalendarIcon width={13} height={13} />
              {fmtDay(task.planned_date)}
            </span>
          )
        )}
      </button>
    </div>
  );
}

/** Menú de una tarea del tablero: cambiarle el nombre, moverla de columna,
 *  ponerle día o borrarla. Sale de la tarea pulsada, como los de iOS. */
function TileMenu({
  task,
  anchor,
  onClose,
  onMove,
  onDelete,
}: {
  task: Task;
  anchor: Anchor;
  onClose: () => void;
  onMove: (to: Stage) => void;
  onDelete: (from: Element) => void;
}) {
  const { rename, setDates } = useTaskActions();
  const [title, setTitle] = useState(task.title);
  const stage = stageOf(task);

  const commitTitle = () => {
    const next = title.trim();
    if (next && next !== task.title) rename.mutate({ id: task.id, title: next });
    else setTitle(task.title);
  };

  const moves: { to: Stage; label: string; icon: ReactNode }[] = {
    todo: [
      { to: "doing" as const, label: "Empezar", icon: <StageGlyph stage="doing" small /> },
      { to: "done" as const, label: "Completar", icon: <StageGlyph stage="done" small /> },
    ],
    doing: [
      { to: "done" as const, label: "Completar", icon: <StageGlyph stage="done" small /> },
      { to: "todo" as const, label: "Volver a Tareas", icon: <StageGlyph stage="todo" small /> },
    ],
    done: [
      { to: "todo" as const, label: "Volver a Tareas", icon: <RotateIcon width={18} height={18} className="text-accent" /> },
      { to: "doing" as const, label: "Volver a En progreso", icon: <StageGlyph stage="doing" small /> },
    ],
  }[stage];

  const row =
    "flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-[16px] transition-colors active:bg-fill pointer-fine:hover:bg-fill/70";

  return (
    <Popover anchor={anchor} onClose={onClose} label="Tarea">
      <div className="divide-y divide-line/80">
        <div className="px-4 py-3">
          {stage === "done" ? (
            <p className="text-[16px] font-semibold text-muted line-through">{task.title}</p>
          ) : (
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              aria-label="Nombre de la tarea"
              className="w-full bg-transparent text-[16px] font-semibold text-ink outline-none"
            />
          )}
        </div>
        {moves.map((m) => (
          <button key={m.to} onClick={() => onMove(m.to)} className={cn(row, "text-ink")}>
            {m.label}
            {m.icon}
          </button>
        ))}
        {stage !== "done" && (
          <>
            <div className="flex min-h-11 items-center justify-between gap-3 px-4">
              <span className="text-[16px] text-ink">Día</span>
              <DateChip
                label="Elegir"
                icon={null}
                value={task.planned_date}
                onChange={(planned_date) => setDates.mutate({ id: task.id, planned_date })}
                className={cn("bg-fill px-2.5 py-1 text-[15px] font-medium", task.planned_date ? "text-ink" : "text-muted")}
              />
            </div>
            <button onClick={(e) => onDelete(e.currentTarget)} className={cn(row, "text-danger")}>
              Eliminar
              <TrashIcon width={19} height={19} />
            </button>
          </>
        )}
      </div>
    </Popover>
  );
}
