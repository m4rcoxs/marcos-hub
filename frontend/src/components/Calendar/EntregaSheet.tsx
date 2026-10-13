import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { useTaskActions, useTasks } from "../../hooks/useTasks";
import type { Task, TaskColor } from "../../lib/types";
import { useUI } from "../../stores/uiStore";
import { CalendarIcon, FlagIcon, XIcon } from "../icons";
import { ColorDots } from "../TodoList/ColorDots";
import { DateChip } from "../TodoList/DateChip";

/** Hoja para crear una entrega o gestionar una existente (cambiarle nombre,
 *  fechas o color, marcarla como hecha, borrarla). Se abre desde el
 *  calendario y desde "Próximos": las entregas no están en la lista de tareas. */
export function EntregaSheet() {
  const { entrega, closeEntrega } = useUI();
  const { data: tasks = [] } = useTasks();
  const reduceMotion = useReducedMotion();

  const existing = entrega && "id" in entrega ? tasks.find((t) => t.id === entrega.id) : undefined;
  // Si la entrega deja de serlo (completada, borrada o sin fecha), se cierra.
  const gone = !!entrega && "id" in entrega && (!existing || !existing.due_date);
  useEffect(() => {
    if (gone) closeEntrega();
  }, [gone, closeEntrega]);

  useEffect(() => {
    if (!entrega) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeEntrega();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [entrega, closeEntrega]);

  const open = !!entrega && !gone;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={closeEntrega}
            className="absolute inset-0 bg-black/40"
          />
          <motion.div
            role="dialog"
            aria-modal
            aria-label={existing ? "Entrega" : "Nueva entrega"}
            // Sale por donde entró: desde abajo.
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 40 }}
            transition={{ type: "spring", bounce: 0, duration: 0.3 }}
            className="relative w-full rounded-t-3xl bg-surface px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 shadow-2xl sm:max-w-sm sm:rounded-3xl sm:pb-5"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted">
                {existing ? "Entrega" : "Nueva entrega"}
              </h2>
              <button
                onClick={closeEntrega}
                aria-label="Cerrar"
                className="-mr-1.5 grid size-8 place-items-center rounded-full bg-fill text-muted active:opacity-60"
              >
                <XIcon width={16} height={16} />
              </button>
            </div>
            {existing ? (
              <EditForm key={existing.id} task={existing} onClose={closeEntrega} />
            ) : (
              <NewForm date={entrega && "date" in entrega ? entrega.date : ""} onClose={closeEntrega} />
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 py-1.5">
      <span className="text-[15px] text-ink">{label}</span>
      {children}
    </div>
  );
}

const titleClass =
  "w-full rounded-xl bg-fill/70 px-3.5 py-2.5 text-[17px] font-semibold text-ink outline-none ring-accent placeholder:font-normal placeholder:text-muted focus:ring-2";
const chipClass = "bg-fill px-3 py-1.5 text-[15px]";

function Fields({
  color,
  due,
  planned,
  onDue,
  onPlanned,
  onColor,
}: {
  color: TaskColor;
  due: string | null;
  planned: string | null;
  onDue: (v: string | null) => void;
  onPlanned: (v: string | null) => void;
  onColor: (c: TaskColor) => void;
}) {
  return (
    <div className="mt-2 divide-y divide-line">
      <Row label="Fecha de entrega">
        <span data-task-color={color} className="inline-flex">
          <DateChip
            label="Elegir fecha"
            icon={<FlagIcon width={15} height={15} />}
            value={due}
            onChange={onDue}
            min={planned}
            className={due ? "bg-[var(--tc-soft)] px-3 py-1.5 text-[15px] font-medium text-[var(--tc)]" : `${chipClass} text-muted`}
          />
        </span>
      </Row>
      <Row label="Día para hacerla">
        <DateChip
          label="Sin día"
          icon={<CalendarIcon width={15} height={15} />}
          value={planned}
          onChange={onPlanned}
          max={due}
          className={`${chipClass} ${planned ? "font-medium text-ink" : "text-muted"}`}
        />
      </Row>
      <Row label="Color">
        <ColorDots value={color} onChange={onColor} />
      </Row>
    </div>
  );
}

function NewForm({ date, onClose }: { date: string; onClose: () => void }) {
  const { add } = useTaskActions();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<string | null>(date || null);
  const [planned, setPlanned] = useState<string | null>(null);
  const [color, setColor] = useState<TaskColor>("orange");
  const ready = !!title.trim() && !!due;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        add.mutate({ title: title.trim(), due_date: due, planned_date: planned, color });
        onClose();
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="¿Qué hay que entregar?"
        aria-label="Título de la entrega"
        enterKeyHint="done"
        className={titleClass}
      />
      <Fields color={color} due={due} planned={planned} onDue={setDue} onPlanned={setPlanned} onColor={setColor} />
      <button
        type="submit"
        disabled={!ready}
        className="mt-4 w-full rounded-xl bg-accent py-3 text-[17px] font-semibold text-white transition active:opacity-70 disabled:opacity-40"
      >
        Añadir entrega
      </button>
    </form>
  );
}

function EditForm({ task, onClose }: { task: Task; onClose: () => void }) {
  const { rename, setDates, complete, remove } = useTaskActions();
  const [title, setTitle] = useState(task.title);

  const commitTitle = () => {
    const next = title.trim();
    if (next && next !== task.title) rename.mutate({ id: task.id, title: next });
    else setTitle(task.title);
  };

  return (
    <div>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={commitTitle}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        aria-label="Título de la entrega"
        className={titleClass}
      />
      <Fields
        color={task.color}
        due={task.due_date}
        planned={task.planned_date}
        // La fecha de entrega no se puede dejar vacía aquí: sin ella dejaría de ser una entrega.
        onDue={(due_date) => due_date && setDates.mutate({ id: task.id, due_date })}
        onPlanned={(planned_date) => setDates.mutate({ id: task.id, planned_date })}
        onColor={(color) => setDates.mutate({ id: task.id, color })}
      />
      <div className="mt-4 flex gap-3">
        <button
          onClick={() => {
            complete.mutate(task.id);
            onClose();
          }}
          className="flex-1 rounded-xl bg-accent py-3 text-[17px] font-semibold text-white transition active:opacity-70"
        >
          Marcar como hecha
        </button>
        <button
          onClick={() => {
            if (confirm(`¿Borrar la entrega "${task.title}"?`)) {
              remove.mutate(task.id);
              onClose();
            }
          }}
          className="rounded-xl bg-fill px-4 py-3 text-[17px] font-semibold text-danger transition active:opacity-70"
        >
          Borrar
        </button>
      </div>
    </div>
  );
}
