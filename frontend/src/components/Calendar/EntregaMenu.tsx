import { AnimatePresence } from "motion/react";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { useTaskActions, useTasks } from "../../hooks/useTasks";
import { cn } from "../../lib/cn";
import type { Task, TaskColor } from "../../lib/types";
import { useUI } from "../../stores/uiStore";
import { CheckCircleIcon, TrashIcon } from "../icons";
import { Popover, useConfirmDelete } from "../Popover";
import { ColorDots } from "../TodoList/ColorDots";
import { DateChip } from "../TodoList/DateChip";

/** Menú emergente de una entrega, al estilo de los menús contextuales de
 *  iOS: sale de lo que has pulsado, sin oscurecer la pantalla, y se cierra
 *  al tocar fuera. Sirve para gestionar una entrega del calendario
 *  (completarla, cambiarle la fecha o el color, borrarla) y para crear una. */
export function EntregaMenu() {
  const { entrega, closeEntrega } = useUI();
  const { data: tasks = [] } = useTasks();
  const { remove } = useTaskActions();
  // El aviso de borrar vive aquí y no dentro del menú, que se cierra al pedirlo.
  const confirmDelete = useConfirmDelete();

  const existing = entrega && "id" in entrega ? tasks.find((t) => t.id === entrega.id) : undefined;
  // Si la entrega deja de serlo (completada o borrada), el menú se cierra.
  const gone = !!entrega && "id" in entrega && (!existing || !existing.due_date);
  useEffect(() => {
    if (gone) closeEntrega();
  }, [gone, closeEntrega]);

  const open = !!entrega && !gone;

  return (
    <>
      <AnimatePresence>
        {open && (
          <Popover
            key={"id" in entrega ? `e${entrega.id}` : "new"}
            anchor={entrega.anchor}
            onClose={closeEntrega}
            label="Entrega"
          >
            {existing ? (
              <Existing
                task={existing}
                onClose={closeEntrega}
                onDelete={(from) => {
                  confirmDelete.ask(from, {
                    title: `¿Eliminar «${existing.title}»?`,
                    message: "Desaparecerá del calendario.",
                    onConfirm: () => remove.mutate(existing.id),
                  });
                  closeEntrega();
                }}
              />
            ) : (
              <Create date={"date" in entrega ? entrega.date : ""} onClose={closeEntrega} />
            )}
          </Popover>
        )}
      </AnimatePresence>
      {confirmDelete.dialog}
    </>
  );
}

/** Fila de acción, como las de un menú de iOS: texto a la izquierda, icono a la derecha. */
function Action({
  label,
  icon,
  danger,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  danger?: boolean;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-[16px] transition-colors active:bg-fill pointer-fine:hover:bg-fill/70",
        danger ? "text-danger" : "text-ink",
      )}
    >
      {label}
      {icon}
    </button>
  );
}

function Setting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 px-4">
      <span className="text-[16px] text-ink">{label}</span>
      {children}
    </div>
  );
}

const dateChip = "bg-fill px-2.5 py-1 text-[15px] font-medium";

function Existing({ task, onClose, onDelete }: { task: Task; onClose: () => void; onDelete: (from: Element) => void }) {
  const { rename, setDates, complete } = useTaskActions();
  const [title, setTitle] = useState(task.title);

  const commitTitle = () => {
    const next = title.trim();
    if (next && next !== task.title) rename.mutate({ id: task.id, title: next });
    else setTitle(task.title);
  };

  return (
    <div data-task-color={task.color} className="divide-y divide-line/80">
      <div className="flex items-center gap-2.5 px-4 py-3">
        <span className="size-2.5 shrink-0 rounded-full bg-[var(--tc-solid)]" />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          aria-label="Título de la entrega"
          className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-ink outline-none"
        />
      </div>

      <Action
        label="Marcar como completada"
        icon={<CheckCircleIcon width={20} height={20} className="text-accent" />}
        onClick={() => {
          complete.mutate(task.id);
          onClose();
        }}
      />
      <Setting label="Fecha">
        <div className="flex items-center gap-2">
          <DateChip
            label="Fecha de entrega"
            icon={null}
            value={task.due_date}
            // No se puede dejar vacía: sin fecha dejaría de ser una entrega.
            required
            onChange={(due_date) => due_date && setDates.mutate({ id: task.id, due_date })}
            className={`${dateChip} text-[var(--tc)]`}
          />
          {task.due_time && <span className="text-[15px] text-muted">{task.due_time}</span>}
        </div>
      </Setting>
      <Setting label="Color">
        <ColorDots value={task.color} onChange={(color) => setDates.mutate({ id: task.id, color })} />
      </Setting>
      <Action
        danger
        label="Eliminar"
        icon={<TrashIcon width={19} height={19} />}
        onClick={(e) => onDelete(e.currentTarget)}
      />
    </div>
  );
}

function Create({ date, onClose }: { date: string; onClose: () => void }) {
  const { add } = useTaskActions();
  const [title, setTitle] = useState("");
  const [due, setDue] = useState<string | null>(date || null);
  const [color, setColor] = useState<TaskColor>("orange");
  const ready = !!title.trim() && !!due;

  return (
    <form
      data-task-color={color}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        add.mutate({ title: title.trim(), due_date: due, color });
        onClose();
      }}
      className="divide-y divide-line/80"
    >
      <div className="flex items-center gap-2.5 px-4 py-3">
        <span className="size-2.5 shrink-0 rounded-full bg-[var(--tc-solid)]" />
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Nueva entrega"
          aria-label="Título de la entrega"
          enterKeyHint="done"
          className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted"
        />
      </div>
      <Setting label="Fecha">
        <DateChip
          label="Elegir"
          icon={null}
          value={due}
          onChange={setDue}
          className={`${dateChip} ${due ? "text-[var(--tc)]" : "text-muted"}`}
        />
      </Setting>
      <Setting label="Color">
        <ColorDots value={color} onChange={setColor} />
      </Setting>
      <button
        type="submit"
        disabled={!ready}
        className="flex min-h-11 w-full items-center justify-center text-[16px] font-semibold text-accent transition-colors active:bg-fill disabled:text-faint pointer-fine:hover:bg-fill/70"
      >
        Añadir
      </button>
    </form>
  );
}
