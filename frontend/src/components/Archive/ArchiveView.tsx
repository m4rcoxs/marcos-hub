import { useState } from "react";
import { useArchivedTasks, useTaskActions } from "../../hooks/useTasks";
import { fmtShortDate } from "../../lib/dates";
import { RotateIcon, XIcon } from "../icons";
import { useConfirmDelete } from "../Popover";

/** Cuántas se pintan de entrada (y con cada "Ver más"): el historial solo
 *  crece, y dibujarlo entero cada vez haría lenta la sección. */
const PAGE = 100;

export function ArchiveView() {
  const { data: all = [], isLoading } = useArchivedTasks();
  const [shown, setShown] = useState(PAGE);
  const tasks = all.slice(0, shown);
  const { restore, removeArchived } = useTaskActions();
  const confirmDelete = useConfirmDelete();

  return (
    <section className="mx-auto max-w-2xl">
      <h1 className="mb-6 text-[34px] font-bold leading-tight tracking-tight text-ink">Completadas</h1>
      {!isLoading && tasks.length === 0 && <p className="card text-[15px] text-muted">Todavía no has completado nada.</p>}
      <ul className={tasks.length ? "card divide-y divide-line !py-2" : "hidden"}>
        {tasks.map((t) => (
          <li key={t.id} className="group flex items-center gap-3 py-2.5">
            <span className="flex-1 text-[15px] text-muted line-through decoration-faint">{t.title}</span>
            {t.completed_at && (
              <span className="text-[13px] tabular-nums text-muted">{fmtShortDate(new Date(`${t.completed_at}Z`))}</span>
            )}
            <button
              onClick={() => restore.mutate(t.id)}
              aria-label="Restaurar"
              title="Volver a pendientes"
              className="text-accent transition active:opacity-60 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
            >
              <RotateIcon width={16} height={16} />
            </button>
            <button
              onClick={(e) =>
                confirmDelete.ask(e.currentTarget, {
                  title: `¿Eliminar «${t.title}»?`,
                  message: "Se borrará del historial.",
                  onConfirm: () => removeArchived.mutate(t.id),
                })
              }
              aria-label="Eliminar"
              className="text-faint transition hover:text-danger pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
            >
              <XIcon width={16} height={16} />
            </button>
          </li>
        ))}
      </ul>
      {all.length > shown && (
        <button
          onClick={() => setShown(shown + PAGE)}
          className="mt-3 w-full py-2 text-center text-[15px] text-accent active:opacity-60"
        >
          Ver más ({all.length - shown})
        </button>
      )}
      {confirmDelete.dialog}
    </section>
  );
}
