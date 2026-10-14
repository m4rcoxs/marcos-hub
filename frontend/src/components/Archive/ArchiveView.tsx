import { useArchivedTasks, useTaskActions } from "../../hooks/useTasks";
import { fmtShortDate } from "../../lib/dates";
import { RotateIcon, XIcon } from "../icons";
import { useConfirmDelete } from "../Popover";

export function ArchiveView() {
  const { data: tasks = [], isLoading } = useArchivedTasks();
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
      {confirmDelete.dialog}
    </section>
  );
}
