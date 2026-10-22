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
import { useCallback, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useArchivedTasks, useTaskActions, useTasks, stageOf, type Stage } from "../../hooks/useTasks";
import { useToday } from "../../hooks/useToday";
import { cn } from "../../lib/cn";
import { fmtTime, sameDay } from "../../lib/dates";
import type { Task } from "../../lib/types";
import { anchorOf, type Anchor } from "../../stores/uiStore";
import { CalendarIcon, CheckIcon, RotateIcon, TrashIcon, XIcon } from "../icons";
import { Popover, useConfirmDelete } from "../Popover";
import { SkeletonRows } from "../Splash";
import { SwipeBackdrop, useSwipeActions } from "../Swipe";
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

/** Centro de tareas: un kanban con las mismas tareas de la lista "Tareas"
 *  (las que no son entregas) y con su mismo aspecto: filas limpias que se
 *  ordenan arrastrando, también de una columna a otra. "Hecho" son las
 *  completadas HOY: a las 00:00 se vacía sola, y lo hecho sigue en
 *  "Tareas completadas". */
export function TaskBoard() {
  const { data: active = [], isLoading } = useTasks();
  const { data: archived = [] } = useArchivedTasks();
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
  // Mientras se arrastra a otra columna, la tarea ya se dibuja allí (en
  // tenue) y las demás le hacen hueco, como al ordenar dentro de una.
  const [dragging, setDragging] = useState<Task | null>(null);
  const [preview, setPreview] = useState<{ stage: Stage; index: number } | null>(null);
  const shown = useMemo<Columns>(() => {
    if (!dragging || !preview) return columns;
    const without = (list: Task[]) => list.filter((t) => t.id !== dragging.id);
    const next = { todo: without(columns.todo), doing: without(columns.doing), done: without(columns.done) };
    next[preview.stage].splice(preview.index, 0, dragging);
    return next;
  }, [columns, dragging, preview]);
  const shownRef = useRef(shown);
  shownRef.current = shown;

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
  const onDragStart = ({ active: a }: DragStartEvent) => setDragging(all.find((t) => t.id === a.id) ?? null);
  const stopDragging = () => {
    setDragging(null);
    setPreview(null);
  };

  const onDragOver = ({ active: a, over }: DragOverEvent) => {
    if (!over || !dragging) return;
    const from = preview?.stage ?? stageOf(dragging);
    const to = columnOf(over.id);
    if (!to || to === from) return; // dentro de la misma columna ya ordena dnd-kit
    const list = shown[to].filter((t) => t.id !== a.id);
    let index = list.length;
    if (!isColumn(over.id)) {
      const rect = a.rect.current.translated;
      const below = rect && rect.top > over.rect.top + over.rect.height / 2;
      index = list.findIndex((t) => t.id === over.id) + (below ? 1 : 0);
    }
    setPreview({ stage: to, index });
  };

  const onDragEnd = ({ over }: DragEndEvent) => {
    const task = dragging;
    const to = preview?.stage ?? (task && stageOf(task));
    const list = to ? shown[to] : [];
    stopDragging();
    if (!task || !to || !over) return;

    let ordered = list.some((t) => t.id === task.id) ? list : [...list, task];
    if (!isColumn(over.id) && over.id !== task.id) {
      const target = ordered.findIndex((t) => t.id === over.id);
      if (target >= 0) ordered = arrayMove(ordered, ordered.findIndex((t) => t.id === task.id), target);
    }
    const i = ordered.findIndex((t) => t.id === task.id);
    if (to !== stageOf(task)) {
      actions.stage.mutate({ task, to, prevId: ordered[i - 1]?.id ?? null, nextId: ordered[i + 1]?.id ?? null });
    } else if (to !== "done" && ordered.some((t, k) => t.id !== columns[to][k]?.id)) {
      // Hecho va siempre por hora; en las otras dos, el orden se guarda.
      actions.move.mutate({ id: task.id, ordered });
    }
  };

  // ── Menú y acciones ──
  const [menu, setMenu] = useState<{ id: number; anchor: Anchor } | null>(null);
  const menuTask = menu && all.find((t) => t.id === menu.id);
  const moveTo = (task: Task, to: Stage) => stageOf(task) !== to && actions.stage.mutate({ task, to });
  const askDelete = (task: Task, from: Element) =>
    confirmDelete.ask(from, {
      title: `¿Eliminar «${task.title}»?`,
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
        onDragCancel={stopDragging}
      >
        {/* Tres columnas si caben; si no (móvil, iPad con el menú abierto), una
            debajo de otra. Se mide el sitio que hay, no la pantalla. */}
        <div className="@container">
          <div className="grid items-start gap-5 @2xl:grid-cols-3">
            {STAGES.map(({ value: stage, label }) => (
              <Column
                key={stage}
                stage={stage}
                label={label}
                count={columns[stage].length}
                footer={
                  stage === "done" && (
                    <p className="pt-2 text-[12px] text-muted">
                      Se vacía cada noche a las 00:00. Lo hecho sigue en «Tareas completadas».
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
                          key={task.id}
                          task={task}
                          stage={stage}
                          ghost={dragging?.id === task.id}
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
              <Row task={dragging} stage={stageOf(dragging)} />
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
      className={cn("card flex min-w-0 flex-col transition-shadow duration-200", isOver && "ring-2 ring-accent/50")}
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
  onOpen: (el: HTMLElement) => void;
  /** El círculo: completar (o, en Hecho, devolverla a Tareas). */
  onAdvance: () => void;
  onDates: (planned_date: string | null) => void;
  onDelete: (from: Element) => void;
}

/** Una tarea del tablero: la misma fila que en la lista de Inicio. */
function Tile({ task, stage, ghost, onOpen, onAdvance, onDates, onDelete }: TileProps) {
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
            onGlyph={advance}
            onOpen={onOpen}
            onDates={onDates}
            onDelete={onDelete}
          />
        </motion.div>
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
  onGlyph,
  onOpen,
  onDates,
  onDelete,
}: {
  task: Task;
  stage: Stage;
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
