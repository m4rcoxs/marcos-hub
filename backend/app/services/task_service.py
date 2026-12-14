"""Lógica de tareas. La usan tanto la API REST como el agente IA, así que
las dos vías se comportan igual y ambas notifican al frontend.

Subtareas (`parent_id`, un solo nivel, nunca en entregas): completar la
tarea completa las suyas; completar la última subtarea completa la tarea, y
recuperar una subtarea recupera la tarea. Borrar la tarea borra sus
subtareas. Fuera de la web (IA, check-ins, Telegram) solo cuentan las tareas
principales: `list_tasks` deja fuera las subtareas salvo que se pidan."""

from datetime import date, datetime

from sqlmodel import Session, col, func, select

from app.event_bus import bus
from app.models import DEFAULT_COLOR, Task
from app.services import habit_service
from app.timeutil import now_utc, to_utc_naive


# En estos campos, pasar None a update_task significa "quitar la fecha".
# Quien no quiera tocarlos no debe incluirlos en los cambios.
DATE_FIELDS = ("due_date", "due_time", "planned_date")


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
    subtasks: bool = False,
) -> list[Task]:
    """`completed_since` (UTC sin zona): de las completadas, solo las hechas
    desde entonces; así los check-ins no cargan todo el historial. `limit`:
    como mucho esas (de las completadas, las más recientes). `subtasks`:
    también las subtareas (la web); si no, solo las tareas principales."""
    query = select(Task).where(Task.archived == archived)
    if not subtasks:
        query = query.where(col(Task.parent_id).is_(None))
    if completed_since is not None:
        query = query.where(col(Task.completed_at) >= completed_since)
    if archived:
        query = query.order_by(col(Task.completed_at).desc())
    else:
        query = query.order_by(col(Task.position))
    if limit is not None:
        query = query.limit(limit)
    return list(session.exec(query))


def subtasks_of(session: Session, task_id: int) -> list[Task]:
    """Las subtareas de una tarea (hechas o no), en su orden."""
    query = select(Task).where(Task.parent_id == task_id).order_by(col(Task.position))
    return list(session.exec(query))


def done_subtasks(session: Session, parent_ids: set[int]) -> list[Task]:
    """Las subtareas ya hechas de esas tareas (la web las enseña tachadas)."""
    if not parent_ids:
        return []
    query = select(Task).where(Task.archived == True, col(Task.parent_id).in_(parent_ids))  # noqa: E712
    return list(session.exec(query.order_by(col(Task.position))))


def create_task(
    session: Session,
    title: str,
    notes: str | None = None,
    due_date: date | None = None,
    planned_date: date | None = None,
    color: str | None = None,
    parent_id: int | None = None,
    due_time: str | None = None,
) -> Task:
    if not title.strip():
        raise TaskRuleError("La tarea necesita un título")
    _check_plan(planned_date, due_date)
    if parent_id is not None:
        parent = _get(session, parent_id)
        if parent.parent_id is not None:
            raise TaskRuleError("Una subtarea no puede tener subtareas")
        if parent.due_date is not None or due_date is not None:
            raise TaskRuleError("Las entregas no llevan subtareas")
        # Las subtareas van en el orden en que se apuntan: al final.
        max_pos = session.exec(select(func.max(Task.position)).where(Task.parent_id == parent_id)).one()
        position = (max_pos + 1.0) if max_pos is not None else 0.0
        if parent.archived:
            # Una subtarea nueva en una tarea hecha: la tarea vuelve a estar pendiente.
            parent.archived, parent.completed_at = False, None
            session.add(parent)
    else:
        # Las tareas nuevas entran arriba del todo.
        min_pos = session.exec(
            select(func.min(Task.position)).where(Task.archived == False)  # noqa: E712
        ).one()
        position = (min_pos - 1.0) if min_pos is not None else 0.0
    task = Task(
        parent_id=parent_id,
        title=title.strip(),
        notes=notes,
        due_date=due_date,
        due_time=due_time if due_date else None,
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
    if task.parent_id is None and task.due_date is not None and subtasks_of(session, task.id):
        raise TaskRuleError("Una tarea con subtareas no puede ser una entrega")
    if completed is True and not task.archived:
        task.completed_at = now_utc()
        task.archived = True
        task.in_progress = False  # hecha: ya no está "en progreso"
        _cascade_complete(session, task)
    elif completed is False and task.archived:
        _cascade_restore(session, task)
        task.completed_at = None
        task.archived = False
    else:
        completed = None  # no ha cambiado: el hábito tampoco
    session.add(task)
    session.commit()
    if completed is not None:
        _sync_study_habit(session, completed)
    session.refresh(task)
    _notify()
    return task


def _sync_study_habit(session: Session, completed: bool) -> None:
    """Hacer una tarea cuenta como estudiar hoy. Al deshacerla, se desmarca
    solo si ya no queda ninguna completada hoy."""
    if not completed:
        since = to_utc_naive(habit_service.today())
        if session.exec(select(Task.id).where(col(Task.completed_at) >= since)).first() is not None:
            return
    habit_service.mark_study(session, completed)


def _cascade_complete(session: Session, task: Task) -> None:
    if task.parent_id is None:
        # Hecha la tarea, hechas sus subtareas (con la misma hora: así
        # "Deshacer" sabe cuáles marcó ella y solo recupera esas).
        for sub in subtasks_of(session, task.id):
            if not sub.archived:
                sub.archived, sub.completed_at, sub.in_progress = True, task.completed_at, False
                session.add(sub)
        return
    parent = session.get(Task, task.parent_id)
    siblings = [s for s in subtasks_of(session, task.parent_id) if s.id != task.id]
    if parent is not None and not parent.archived and all(s.archived for s in siblings):
        # Era la última que faltaba: la tarea queda hecha.
        parent.archived, parent.completed_at, parent.in_progress = True, task.completed_at, False
        session.add(parent)


def _cascade_restore(session: Session, task: Task) -> None:
    if task.parent_id is None:
        for sub in subtasks_of(session, task.id):
            if sub.archived and sub.completed_at == task.completed_at:
                sub.archived, sub.completed_at = False, None
                session.add(sub)
        return
    parent = session.get(Task, task.parent_id)
    if parent is not None and parent.archived:
        parent.archived, parent.completed_at = False, None
        session.add(parent)


def complete_task(session: Session, task_id: int) -> Task:
    return update_task(session, task_id, completed=True)


def delete_task(session: Session, task_id: int) -> None:
    task = _get(session, task_id)
    for sub in subtasks_of(session, task.id):
        session.delete(sub)
    if task.parent_id is not None:
        # Si quedan subtareas y todas están hechas, la tarea queda hecha.
        parent = session.get(Task, task.parent_id)
        rest = [s for s in subtasks_of(session, task.parent_id) if s.id != task.id]
        if parent is not None and rest and not parent.archived and all(s.archived for s in rest):
            parent.archived, parent.completed_at = True, max(s.completed_at or now_utc() for s in rest)
            session.add(parent)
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
