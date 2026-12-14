import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import {
  stageOf,
  subtaskSummary,
  subtasksOf,
  useAllTasks,
  useArchivedTasks,
  useTaskActions,
  useTasks,
  type Stage,
} from "../../hooks/useTasks";
import { useToday } from "../../hooks/useToday";
import { cn } from "../../lib/cn";
import { fmtTime, sameDay } from "../../lib/dates";
import type { Task } from "../../lib/types";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { CalendarIcon, CheckIcon, RotateIcon, TrashIcon, XIcon } from "../icons";
import { Popover, useConfirmDelete } from "../Popover";
import { SkeletonRows } from "../Splash";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";
import { Subtasks, SubtaskToggle, useOpenTasks } from "../TaskCenter/Subtasks";
import { AddTask } from "../TodoList/AddTask";
import { DateChip } from "../TodoList/DateChip";

const STAGES: { value: Stage; label: string }[] = [
  { value: "todo", label: "Tareas" },
  { value: "doing", label: "En progreso" },
  { value: "done", label: "Hecho" },
];
const COMPLETE_DELAY_MS = 380;

type Columns = Record<Stage, Task[]>;
/** Las columnas son droppables con id de texto; las tareas, con su id numérico. */
const isColumn = (id: UniqueIdentifier): id is Stage => typeof id === "string";

/** Tablero (antes "Centro de tareas"): un kanban con las mismas tareas de la lista "Tareas"
 *  (las que no son entregas) y con su mismo aspecto: filas limpias que se
 *  ordenan arrastrando, también de una columna a otra. "Hecho" son las
 *  completadas HOY: a las 00:00 se vacía sola (no se borra nada: siguen
 *  guardadas como completadas). Las que tienen subtareas las despliegan
 *  con "› 1 de 2 subtareas", como en el Centro de tareas; las demás son
 *  solo su título. */
export function TaskBoard() {
  const { data: active = [], isLoading } = useTasks();
  const { data: everything = [] } = useAllTasks();
  const { data: archived = [] } = useArchivedTasks();
  const open = useOpenTasks();
  const actions = useTaskActions();
  const confirmDelete = useConfirmDelete();
  const today = useToday();

  const columns = useMemo<Columns>(() => {
    const tasks = active.filter((t) => !t.due_date);
    return {
      todo: tasks.filter((t) => !t.in_progress),
      doing: tasks.filter((t) => t.in_progress),
      done: archived.filter(
        (t) => !t.due_date && t.completed_at && sameDay(new Date(`${t.completed_at}Z`), today),
      ),
    };
  }, [active, archived, today]);

  // ── Arrastrar ──
  // `held` es dónde se dibuja la tarea que se mueve: mientras se arrastra
  // (ya en la otra columna, en tenue, y las demás le hacen hueco) y, al
  // soltarla, hasta que los datos la tienen ahí. Si entre medias volviera un
  // instante a su columna de origen, dnd-kit perdería su registro y esa
  // tarea ya no se podría volver a arrastrar (y además parpadearía).
  const [dragging, setDragging] = useState<Task | null>(null);
  const [held, setHeld] = useState<{ task: Task; stage: Stage; index: number } | null>(null);
  const shown = useMemo<Columns>(() => {
    if (!held) return columns;
    const without = (list: Task[]) => list.filter((t) => t.id !== held.task.id);
    const next = { todo: without(columns.todo), doing: without(columns.doing), done: without(columns.done) };
    next[held.stage].splice(Math.min(held.index, next[held.stage].length), 0, held.task);
    return next;
  }, [columns, held]);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // En cuanto los datos ya la tienen donde se soltó, se deja de sujetar.
  useEffect(() => {
    if (!held || dragging) return;
    const index = columns[held.stage].findIndex((t) => t.id === held.task.id);
    if (held.stage === "done" ? index >= 0 : index === held.index) setHeld(null);
  }, [columns, held, dragging]);

  // Cada vez que una tarea aparece en otra columna, su fila es nueva (otra
  // key). Si no, al volver a una columna de la que se estaba yendo, React
  // reaprovecharía la fila saliente y dnd-kit la daría de baja al terminar
  // de irse la otra: esa tarea dejaría de poder arrastrarse.
  const versions = useRef(new Map<number, { stage: Stage; v: number }>());
  const keyOf = (id: number, stage: Stage) => {
    const seen = versions.current.get(id);
    if (!seen) versions.current.set(id, { stage, v: 0 });
    else if (seen.stage !== stage) versions.current.set(id, { stage, v: seen.v + 1 });
    return `${id}:${versions.current.get(id)!.v}`;
  };

  const columnOf = (id: UniqueIdentifier): Stage | undefined =>
    isColumn(id) ? id : STAGES.map((s) => s.value).find((s) => shown[s].some((t) => t.id === id));

  // Lo que hay bajo el dedo: una tarea si la hay; si no, la más cercana de
  // esa columna (o la columna, si está vacía).
  const collision = useCallback<CollisionDetection>((args) => {
    const within = pointerWithin(args);
    const hits = within.length ? within : rectIntersection(args);
    const task = hits.find((h) => !isColumn(h.id));
    if (task) return [task];
    const column = hits.find((h) => isColumn(h.id));
    if (!column) return hits;
    const ids = new Set<UniqueIdentifier>(shownRef.current[column.id as Stage].map((t) => t.id));
    const near = closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => ids.has(c.id)),
    });
    return near.length ? [near[0]] : [column];
  }, []);

  const sensors = useSensors(
    // Con ratón, 5 px de margen: un clic normal abre el menú, no arrastra.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // En táctil, mantener pulsado para arrastrar (como en iOS): deslizar a
    // los lados sigue libre para completar o borrar, y el scroll no mueve nada.
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const all = [...columns.todo, ...columns.doing, ...columns.done];
  const shownAll = [...shown.todo, ...shown.doing, ...shown.done];
  // La columna en la que se ve ahora (puede que aún sujeta, recién soltada).
  const placeOf = (task: Task) => (held?.task.id === task.id ? held.stage : stageOf(task));

  const onDragStart = ({ active: a }: DragStartEvent) => setDragging(shownAll.find((t) => t.id === a.id) ?? null);

  const onDragOver = ({ active: a, over }: DragOverEvent) => {
    if (!over || !dragging) return;
    const from = placeOf(dragging);
    const to = columnOf(over.id);
    if (!to || to === from) return; // dentro de la misma columna ya ordena dnd-kit
    const list = shown[to].filter((t) => t.id !== a.id);
    let index = list.length;
    if (!isColumn(over.id)) {
      const rect = a.rect.current.translated;
      const below = rect && rect.top > over.rect.top + over.rect.height / 2;
      index = list.findIndex((t) => t.id === over.id) + (below ? 1 : 0);
    }
    setHeld({ task: dragging, stage: to, index });
  };

  const onDragCancel = () => {
    setDragging(null);
    setHeld(null);
  };

  const onDragEnd = ({ over }: DragEndEvent) => {
    const task = dragging;
    setDragging(null);
    if (!task || !over) return setHeld(null);
    const to = placeOf(task);

    let ordered = shown[to];
    if (!isColumn(over.id) && over.id !== task.id) {
      const target = ordered.findIndex((t) => t.id === over.id);
      if (target >= 0) ordered = arrayMove(ordered, ordered.findIndex((t) => t.id === task.id), target);
    }
    const i = ordered.findIndex((t) => t.id === task.id);
    const release = { onSettled: () => setHeld(null) };

    if (to !== stageOf(task)) {
      // Hecho va siempre por hora: la recién completada, arriba.
      setHeld({ task, stage: to, index: to === "done" ? 0 : i });
      actions.stage.mutate(
        { task, to, prevId: ordered[i - 1]?.id ?? null, nextId: ordered[i + 1]?.id ?? null },
        release,
      );
    } else if (to !== "done" && ordered.some((t, k) => t.id !== columns[to][k]?.id)) {
      // En Tareas y En progreso, el orden se guarda.
      setHeld({ task, stage: to, index: i });
      actions.move.mutate({ id: task.id, ordered }, release);
    } else {
      setHeld(null);
    }
  };

  // ── Menú y acciones ──
  const [menu, setMenu] = useState<{ id: number; anchor: Anchor } | null>(null);
  const menuTask = menu && all.find((t) => t.id === menu.id);
  const moveTo = (task: Task, to: Stage) => stageOf(task) !== to && actions.stage.mutate({ task, to });
  const askDelete = (task: Task, from: Element) =>
    confirmDelete.ask(from, {
      title: `¿Eliminar «${task.title}»?`,
      message: task.parent_id == null && subtasksOf(everything, task.id).length ? "Se borrarán también sus subtareas." : undefined,
      onConfirm: () => actions.remove.mutate(task.id),
    });

  return (
    <MotionConfig reducedMotion="user">
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        {/* Tres columnas si caben; si no (móvil, iPad con el menú abierto), una
            debajo de otra. Se mide el sitio que hay, no la pantalla. */}
        <div className="@container">
          <div className="grid grid-cols-1 items-start gap-5 @2xl:grid-cols-3">
            {STAGES.map(({ value: stage, label }) => (
              <Column
                key={stage}
                stage={stage}
                label={label}
                count={columns[stage].length}
                footer={
                  stage === "done" && (
                    <p className="pt-2 text-[12px] text-muted">
                      Se vacía cada noche a las 00:00.
                    </p>
                  )
                }
              >
                {stage === "todo" && <AddTask onAdd={(task) => actions.add.mutate(task)} />}
                {isLoading && stage !== "done" && <SkeletonRows />}
                <SortableContext items={shown[stage].map((t) => t.id)} strategy={verticalListSortingStrategy}>
                  <ul className="-mx-2 px-2 pt-1">
                    <AnimatePresence initial={false}>
                      {shown[stage].map((task) => (
                        <Tile
                          key={keyOf(task.id, stage)}
                          task={task}
                          stage={stage}
                          ghost={dragging?.id === task.id}
                          open={open.isOpen(task.id)}
                          onToggle={() => open.toggle(task.id)}
                          subtasks={
                            <Subtasks
                              key="subs"
                              surface
                              parent={task}
                              subtasks={subtasksOf(everything, task.id)}
                              onDelete={(sub, from) => askDelete(sub, from)}
                            />
                          }
                          onOpen={(el) => setMenu({ id: task.id, anchor: anchorOf(el) })}
                          onAdvance={() => moveTo(task, stage === "done" ? "todo" : "done")}
                          onDates={(planned_date) => actions.setDates.mutate({ id: task.id, planned_date })}
                          onDelete={(from) => askDelete(task, from)}
                        />
                      ))}
                    </AnimatePresence>
                  </ul>
                </SortableContext>
                {!isLoading && shown[stage].length === 0 && <Empty stage={stage} />}
              </Column>
            ))}
          </div>
        </div>

        {/* La fila que va pegada al dedo o al puntero, como en la lista de Inicio */}
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <div className="cursor-grabbing rounded-xl bg-surface shadow-lg ring-1 ring-line">
              <Row
                task={dragging}
                stage={stageOf(dragging)}
                summary={stageOf(dragging) === "done" ? null : subtaskSummary(everything, dragging.id)}
              />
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

/** Cada columna es una tarjeta como la de "Tareas" de Inicio. */
function Column({
  stage,
  label,
  count,
  footer,
  children,
}: {
  stage: Stage;
  label: string;
  count: number;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn("section flex min-w-0 flex-col rounded-2xl transition-shadow duration-200", isOver && "ring-2 ring-accent/50")}
    >
      <header className="mb-2 flex items-center gap-2">
        <StageGlyph stage={stage} small />
        <h2 className="text-[17px] font-semibold text-ink">{label}</h2>
        {count > 0 && <span className="ml-auto text-[15px] font-semibold tabular-nums text-accent">{count}</span>}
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
  return <p className="py-8 text-center text-[15px] text-muted">{text}</p>;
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
      <svg viewBox="0 0 22 22" className={cn("block shrink-0 text-accent", size)} aria-hidden>
        <circle cx="11" cy="11" r="10.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M11 4.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />
      </svg>
    );
  }
  return <span className={cn("block shrink-0 rounded-full border-[1.5px] border-faint", size)} />;
}

interface TileProps {
  task: Task;
  stage: Stage;
  /** Es la que se está arrastrando: su sitio queda marcado, en tenue. */
  ghost: boolean;
  /** Sus subtareas desplegadas (si tiene). */
  open: boolean;
  onToggle: () => void;
  subtasks: ReactNode;
  onOpen: (el: HTMLElement) => void;
  /** El círculo: completar (o, en Hecho, devolverla a Tareas). */
  onAdvance: () => void;
  onDates: (planned_date: string | null) => void;
  onDelete: (from: Element) => void;
}

/** Una tarea del tablero: la misma fila que en la lista de Inicio. */
function Tile({ task, stage, ghost, open, onToggle, subtasks, onOpen, onAdvance, onDates, onDelete }: TileProps) {
  const { data: all = [] } = useAllTasks();
  // En Hecho no se despliegan: la tarea ya está cerrada con todas.
  const summary = stage === "done" ? null : subtaskSummary(all, task.id);
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: task.id });
  const [checking, setChecking] = useState(false);
  const done = stage === "done";

  const advance = () => {
    if (done) return onAdvance();
    if (checking) return;
    setChecking(true); // primero se marca y luego pasa a Hecho
    setTimeout(onAdvance, COMPLETE_DELAY_MS);
  };
  // Como en la lista de tareas: derecha completa, izquierda borra.
  const swipe = useSwipeActions<HTMLDivElement>({
    onRight: done ? undefined : advance,
    onLeft: done ? undefined : (row) => onDelete(row),
    disabled: ghost, // mientras se arrastra, nada de deslizar
  });

  return (
    // Igual que en TodoItem: el <li> se mueve al ordenar y la animación de
    // entrada/salida va en una capa interior.
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("relative rounded-xl transition-opacity", ghost && "opacity-30")}
    >
      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: "auto" }}
        exit={{ opacity: 0, height: 0, transition: { duration: 0.22 } }}
        transition={{ duration: 0.18 }}
        // isolate: sin él, Safari no recorta bien lo que se desplaza dentro.
        className="relative isolate overflow-hidden rounded-xl"
      >
        {/* Se arrastra y se desliza la fila de la tarea; sus subtareas, debajo,
            van aparte (cada una con su propio deslizar). */}
        <div className="relative isolate overflow-hidden rounded-xl">
          {swipe.touch && !done && <SwipeBackdrop x={swipe.x} complete remove />}
          <motion.div
            ref={swipe.ref}
            {...attributes}
            {...listeners}
            style={{ x: swipe.x }}
            className={cn(
              "relative cursor-grab touch-manipulation [-webkit-touch-callout:none] active:cursor-grabbing",
              swipe.touch && "select-none",
            )}
          >
            <Row
              task={task}
              stage={checking ? "done" : stage}
              summary={summary}
              open={open}
              onToggle={onToggle}
              onGlyph={advance}
              onOpen={onOpen}
              onDates={onDates}
              onDelete={onDelete}
            />
          </motion.div>
        </div>
        <AnimatePresence initial={false}>{summary && open && !ghost && subtasks}</AnimatePresence>
      </motion.div>
    </li>
  );
}

const stopDrag = { onPointerDown: (e: PointerEvent) => e.stopPropagation() };

/** Lo que se ve de una tarea (también la copia que se arrastra): círculo,
 *  título y su día debajo, como en la lista de Inicio. */
function Row({
  task,
  stage,
  summary,
  open = false,
  onToggle,
  onGlyph,
  onOpen,
  onDates,
  onDelete,
}: {
  task: Task;
  stage: Stage;
  /** "1 de 2 subtareas" (o null si no tiene). */
  summary?: string | null;
  open?: boolean;
  onToggle?: () => void;
  onGlyph?: () => void;
  onOpen?: (el: HTMLElement) => void;
  onDates?: (planned_date: string | null) => void;
  onDelete?: (from: Element) => void;
}) {
  const done = stage === "done";
  const completedAt = task.completed_at && new Date(`${task.completed_at}Z`);

  const plannedChip = (
    <DateChip
      compact
      label="Día en que la harás"
      icon={<CalendarIcon width={15} height={15} />}
      value={task.planned_date}
      onChange={(planned_date) => onDates?.(planned_date)}
      className={task.planned_date ? "text-muted" : "text-faint"}
    />
  );

  return (
    <div className="group relative flex items-center gap-3 bg-surface px-1 py-2.5">
      <button
        onClick={onGlyph}
        {...stopDrag}
        aria-label={done ? "Devolver a Tareas" : "Completar tarea"}
        title={done ? "Devolver a Tareas" : "Completar"}
        className="shrink-0 rounded-full transition active:opacity-60"
      >
        <StageGlyph stage={stage} />
      </button>

      <div className="min-w-0 flex-1">
        {/* Tocar el título abre su menú (mover de columna, día, borrar) */}
        <button onClick={(e) => onOpen?.(e.currentTarget)} className="block w-full text-left">
          <span
            className={cn(
              "block select-none break-words text-[15px] transition-colors",
              done ? "text-muted line-through decoration-faint" : "text-ink",
            )}
          >
            {task.title}
          </span>
        </button>
        {summary &&
          (onToggle ? (
            <SubtaskToggle summary={summary} open={open} onToggle={onToggle} />
          ) : (
            <span className="mt-0.5 block text-[13px] text-muted">{summary}</span>
          ))}
        {done && completedAt ? (
          <span className="mt-0.5 block text-[13px] tabular-nums text-success">Hecha a las {fmtTime(completedAt)}</span>
        ) : (
          task.planned_date && <div className="mt-0.5 flex">{plannedChip}</div>
        )}
      </div>

      {!done && (
        <>
          {/* Sin día todavía: un icono discreto para ponerlo */}
          {!task.planned_date && plannedChip}
          <button
            onClick={(e) => onDelete?.(e.currentTarget)}
            {...stopDrag}
            aria-label="Eliminar tarea"
            className="text-faint transition hover:text-danger focus:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
          >
            <XIcon width={16} height={16} />
          </button>
        </>
      )}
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
