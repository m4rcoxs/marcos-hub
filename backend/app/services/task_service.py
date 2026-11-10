"""Lógica de tareas. La usan tanto la API REST como el agente IA, así que
las dos vías se comportan igual y ambas notifican al frontend."""

from datetime import date, datetime

from sqlmodel import Session, col, func, select

from app.event_bus import bus
from app.models import DEFAULT_COLOR, Task
from app.timeutil import now_utc


# En estos campos, pasar None a update_task significa "quitar la fecha".
# Quien no quiera tocarlos no debe incluirlos en los cambios.
DATE_FIELDS = ("due_date", "planned_date")


class TaskNotFound(Exception):
    pass


class TaskRuleError(Exception):
    """El cambio pedido rompe una regla (p. ej. planificar tras la entrega)."""


def _check_plan(planned: date | None, due: date | None) -> None:
    if planned and due and planned > due:
        raise TaskRuleError(
            f"No se puede planificar para el {planned.isoformat()}: la fecha de entrega es "
            f"el {due.isoformat()} y no se puede posponer más allá."
        )


def _notify() -> None:
    bus.publish("tasks.changed")


def _get(session: Session, task_id: int) -> Task:
    task = session.get(Task, task_id)
    if task is None:
        raise TaskNotFound(f"No existe la tarea {task_id}")
    return task


def list_tasks(
    session: Session,
    archived: bool = False,
    completed_since: datetime | None = None,
    limit: int | None = None,
) -> list[Task]:
    """`completed_since` (UTC sin zona): de las completadas, solo las hechas
    desde entonces; así los check-ins no cargan todo el historial. `limit`:
    como mucho esas (de las completadas, las más recientes)."""
    query = select(Task).where(Task.archived == archived)
    if completed_since is not None:
        query = query.where(col(Task.completed_at) >= completed_since)
    if archived:
        query = query.order_by(col(Task.completed_at).desc())
    else:
        query = query.order_by(col(Task.position))
    if limit is not None:
        query = query.limit(limit)
    return list(session.exec(query))


def create_task(
    session: Session,
    title: str,
    notes: str | None = None,
    due_date: date | None = None,
    planned_date: date | None = None,
    color: str | None = None,
) -> Task:
    if not title.strip():
        raise TaskRuleError("La tarea necesita un título")
    _check_plan(planned_date, due_date)
    # Las tareas nuevas entran arriba del todo.
    min_pos = session.exec(
        select(func.min(Task.position)).where(Task.archived == False)  # noqa: E712
    ).one()
    position = (min_pos - 1.0) if min_pos is not None else 0.0
    task = Task(
        title=title.strip(),
        notes=notes,
        due_date=due_date,
        planned_date=planned_date,
        color=color or DEFAULT_COLOR,
        position=position,
    )
    session.add(task)
    session.commit()
    session.refresh(task)
    _notify()
    return task


def update_task(session: Session, task_id: int, **changes) -> Task:
    task = _get(session, task_id)
    completed = changes.pop("completed", None)
    if changes.get("planned_date") is not None:
        # La entrega que valdrá tras el cambio (quitarla en el mismo cambio también cuenta).
        due = changes["due_date"] if "due_date" in changes else task.due_date
        _check_plan(changes["planned_date"], due)
    for key, value in changes.items():
        if key in DATE_FIELDS:
            setattr(task, key, value)  # None = quitar la fecha
        elif value is not None:
            value = value.strip() if isinstance(value, str) else value
            if key == "title" and not value:
                continue  # un título vacío (p. ej. de la IA) no borra el que hay
            setattr(task, key, value)
    # Si la entrega se adelanta, el plan no puede quedarse por detrás.
    if task.planned_date and task.due_date and task.planned_date > task.due_date:
        task.planned_date = task.due_date
    if completed is True:
        task.completed_at = now_utc()
        task.archived = True
        task.in_progress = False  # hecha: ya no está "en progreso"
    elif completed is False:
        task.completed_at = None
        task.archived = False
    session.add(task)
    session.commit()
    session.refresh(task)
    _notify()
    return task


def complete_task(session: Session, task_id: int) -> Task:
    return update_task(session, task_id, completed=True)


def delete_task(session: Session, task_id: int) -> None:
    task = _get(session, task_id)
    session.delete(task)
    session.commit()
    _notify()


def move_task(
    session: Session, task_id: int, prev_id: int | None, next_id: int | None
) -> Task:
    """Coloca la tarea entre ``prev_id`` y ``next_id`` (cualquiera puede ser
    None si va al principio o al final)."""
    task = _get(session, task_id)
    prev_pos = _get(session, prev_id).position if prev_id is not None else None
    next_pos = _get(session, next_id).position if next_id is not None else None

    if prev_pos is not None and next_pos is not None:
        new_pos = (prev_pos + next_pos) / 2
        if abs(next_pos - prev_pos) < 1e-9:
            _renumber(session)
            return move_task(session, task_id, prev_id, next_id)
    elif prev_pos is not None:
        new_pos = prev_pos + 1.0
    elif next_pos is not None:
        new_pos = next_pos - 1.0
    else:
        new_pos = 0.0

    task.position = new_pos
    session.add(task)
    session.commit()
    session.refresh(task)
    _notify()
    return task


def _renumber(session: Session) -> None:
    """Reparte de nuevo las posiciones cuando los decimales se agotan."""
    for index, task in enumerate(list_tasks(session)):
        task.position = float(index)
        session.add(task)
    session.commit()
