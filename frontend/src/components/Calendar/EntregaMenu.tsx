import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTaskActions, useTasks } from "../../hooks/useTasks";
import { cn } from "../../lib/cn";
import type { Task, TaskColor } from "../../lib/types";
import { useUI, type Anchor } from "../../stores/uiStore";
import { CheckCircleIcon, TrashIcon } from "../icons";
import { ColorDots } from "../TodoList/ColorDots";
import { DateChip } from "../TodoList/DateChip";

const WIDTH = 272;
const MARGIN = 12;
const GAP = 8;

/** Menú emergente de una entrega, al estilo de los menús contextuales de
 *  iOS: sale de lo que has pulsado, sin oscurecer la pantalla, y se cierra
 *  al tocar fuera. Sirve para gestionar una entrega del calendario
 *  (completarla, cambiarle la fecha o el color, borrarla) y para crear una. */
export function EntregaMenu() {
  const { entrega, closeEntrega } = useUI();
  const { data: tasks = [] } = useTasks();

  const existing = entrega && "id" in entrega ? tasks.find((t) => t.id === entrega.id) : undefined;
  // Si la entrega deja de serlo (completada o borrada), el menú se cierra.
  const gone = !!entrega && "id" in entrega && (!existing || !existing.due_date);
  useEffect(() => {
    if (gone) closeEntrega();
  }, [gone, closeEntrega]);

  useEffect(() => {
    if (!entrega) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeEntrega();
    // Va anclado a un punto de la pantalla: si esta se mueve, se cierra.
    const onMove = () => closeEntrega();
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, { passive: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove);
    };
  }, [entrega, closeEntrega]);

  const open = !!entrega && !gone;

  return (
    <AnimatePresence>
      {open && (
        <Popover key={"id" in entrega ? `e${entrega.id}` : "new"} anchor={entrega.anchor} onClose={closeEntrega}>
          {existing ? (
            <Existing task={existing} onClose={closeEntrega} />
          ) : (
            <Create date={"date" in entrega ? entrega.date : ""} onClose={closeEntrega} />
          )}
        </Popover>
      )}
    </AnimatePresence>
  );
}

function Popover({ anchor, onClose, children }: { anchor: Anchor; onClose: () => void; children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => setHeight(ref.current?.offsetHeight ?? 0), []);

  // Debajo de lo pulsado si cabe; si no, encima. Siempre dentro de la pantalla.
  const centerX = anchor.left + anchor.width / 2;
  const left = Math.min(Math.max(centerX - WIDTH / 2, MARGIN), window.innerWidth - WIDTH - MARGIN);
  const below = anchor.top + anchor.height + GAP;
  const fitsBelow = below + height <= window.innerHeight - MARGIN;
  const top = fitsBelow ? below : Math.max(anchor.top - GAP - height, MARGIN);
  // Crece desde el punto pulsado, y vuelve a él al cerrarse.
  const origin = `${centerX - left}px ${fitsBelow ? "0%" : "100%"}`;
  const hidden = reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.86 };

  return (
    <>
      {/* Capa invisible: tocar fuera cierra el menú */}
      <div className="fixed inset-0 z-[60]" onPointerDown={onClose} />
      <motion.div
        ref={ref}
        role="dialog"
        aria-label="Entrega"
        initial={hidden}
        animate={{ opacity: 1, scale: 1 }}
        exit={hidden}
        transition={{ type: "spring", bounce: 0, duration: 0.26 }}
        style={{ left, top, width: WIDTH, transformOrigin: origin, visibility: height ? "visible" : "hidden" }}
        className="fixed z-[61] overflow-hidden rounded-2xl border border-line/80 bg-surface/85 shadow-[0_12px_44px_rgb(0_0_0/0.28)] backdrop-blur-2xl backdrop-saturate-150"
      >
        {children}
      </motion.div>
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
  onClick: () => void;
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

function Existing({ task, onClose }: { task: Task; onClose: () => void }) {
  const { rename, setDates, complete, remove } = useTaskActions();
  const [title, setTitle] = useState(task.title);
  const [confirming, setConfirming] = useState(false);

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
        <DateChip
          label="Fecha de entrega"
          icon={null}
          value={task.due_date}
          // No se puede dejar vacía: sin fecha dejaría de ser una entrega.
          onChange={(due_date) => due_date && setDates.mutate({ id: task.id, due_date })}
          className={`${dateChip} text-[var(--tc)]`}
        />
      </Setting>
      <Setting label="Color">
        <ColorDots value={task.color} onChange={(color) => setDates.mutate({ id: task.id, color })} />
      </Setting>
      {/* Borrar pide un segundo toque en la misma fila, sin ventanas del sistema */}
      <Action
        danger
        label={confirming ? "Tocar otra vez para eliminar" : "Eliminar"}
        icon={<TrashIcon width={19} height={19} />}
        onClick={() => {
          if (!confirming) return setConfirming(true);
          remove.mutate(task.id);
          onClose();
        }}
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
