"""Herramientas que el LLM puede invocar.

Cada herramienta llama a los MISMOS servicios que usa la API REST, así que
el resultado es idéntico a hacerlo a mano en la UI (incluido el aviso SSE
que refresca el frontend).
"""

import asyncio
from datetime import date, timedelta
from typing import Any

from sqlmodel import Session

from app.config import get_settings
from app.db import engine
from app.integrations.calendar.base import CalendarError, EventData
from app.models import Task
from app.services import task_service
from app.services.calendar_service import CalendarService
from app.services.task_service import TaskNotFound, TaskRuleError
from app.timeutil import parse_dt

TOOL_LABELS = {
    "list_tasks": "Consultando tareas",
    "add_task": "Añadiendo tarea",
    "update_task": "Editando tarea",
    "complete_task": "Completando tarea",
    "delete_task": "Borrando tarea",
    "list_events": "Consultando calendario",
    "create_event": "Creando evento",
    "update_event": "Modificando evento",
    "delete_event": "Borrando evento",
}


# Cómo contar lo hecho si el modelo no llega a redactar su respuesta.
TOOL_DONE = {
    "add_task": "tarea añadida",
    "update_task": "tarea actualizada",
    "complete_task": "tarea completada",
    "delete_task": "tarea borrada",
    "create_event": "evento creado",
    "update_event": "evento modificado",
    "delete_event": "evento borrado",
}


def _fn(name: str, description: str, properties: dict, required: list[str]) -> dict:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {"type": "object", "properties": properties, "required": required},
        },
    }


_STR = {"type": "string"}
_INT = {"type": "integer"}
_DATE = {"type": "string", "description": "Fecha YYYY-MM-DD"}
_DUE = {"type": "string", "description": "Fecha de ENTREGA o límite, YYYY-MM-DD"}
_PLANNED = {
    "type": "string",
    "description": "Día en que Marcos piensa hacerla, YYYY-MM-DD. Nunca posterior a due_date",
}
_DATETIME = {
    "type": "string",
    "description": "Fecha-hora ISO 8601 con offset, ej. 2026-10-12T10:00:00+02:00",
}

TOOL_SCHEMAS: list[dict] = [
    _fn(
        "list_tasks",
        "Lista las tareas pendientes. Con include_completed añade aparte las ya "
        "completadas, que solo sirven de historial: no son tareas por hacer.",
        {"include_completed": {"type": "boolean"}},
        [],
    ),
    _fn(
        "add_task",
        "Añade una tarea a la lista de tareas.",
        {"title": _STR, "notes": _STR, "due_date": _DUE, "planned_date": _PLANNED},
        ["title"],
    ),
    _fn(
        "update_task",
        "Edita una tarea pendiente. Para reorganizarla a otro día cambia planned_date; "
        "due_date solo si Marcos dice que la entrega ha cambiado. Para QUITAR una "
        'fecha envía ese campo como cadena vacía "". Los campos que no envíes no cambian.',
        {
            "task_id": _INT,
            "title": _STR,
            "notes": _STR,
            "due_date": _DUE,
            "planned_date": _PLANNED,
        },
        ["task_id"],
    ),
    _fn("complete_task", "Marca una tarea como completada.", {"task_id": _INT}, ["task_id"]),
    _fn("delete_task", "Elimina una tarea definitivamente.", {"task_id": _INT}, ["task_id"]),
    _fn(
        "list_events",
        "Lista los eventos del calendario entre dos fechas (ambas incluidas).",
        {"start_date": _DATE, "end_date": _DATE},
        ["start_date", "end_date"],
    ),
    _fn(
        "create_event",
        "Crea un evento en el calendario. Si no se indica fin, dura 1 hora.",
        {
            "title": _STR,
            "start": _DATETIME,
            "end": _DATETIME,
            "all_day": {"type": "boolean"},
            "location": _STR,
            "notes": _STR,
        },
        ["title", "start"],
    ),
    _fn(
        "update_event",
        "Modifica un evento existente (usa el id exacto). Si solo cambias el "
        "inicio, la duración se conserva.",
        {
            "event_id": _STR,
            "title": _STR,
            "start": _DATETIME,
            "end": _DATETIME,
            "location": _STR,
            "notes": _STR,
        },
        ["event_id"],
    ),
    _fn("delete_event", "Elimina un evento del calendario.", {"event_id": _STR}, ["event_id"]),
]


EVENT_WRITE_TOOLS = {"create_event", "update_event", "delete_event"}
READ_ONLY_ERROR = "El calendario es de solo lectura: los eventos se gestionan en la app Calendario."


def available_tools() -> list[dict]:
    """Las herramientas que se le ofrecen al modelo según la configuración."""
    if not get_settings().calendar_read_only:
        return TOOL_SCHEMAS
    return [t for t in TOOL_SCHEMAS if t["function"]["name"] not in EVENT_WRITE_TOOLS]


def task_to_dict(task: Task) -> dict:
    return {
        "id": task.id,
        "title": task.title,
        "notes": task.notes,
        "due_date": task.due_date.isoformat() if task.due_date else None,
        "planned_date": task.planned_date.isoformat() if task.planned_date else None,
        "completed": task.completed_at is not None,
    }


def event_to_dict(event_id: str, ev: EventData) -> dict:
    return {
        "id": event_id,
        "title": ev.title,
        "start": ev.start.isoformat(),
        "end": ev.end.isoformat(),
        "all_day": ev.all_day,
        "location": ev.location,
        "calendar": ev.calendar,
        "recurring": ev.recurring,
    }


_NO_DATE = {"", "none", "null", "ninguna", "sin fecha"}


def _opt_date(value: str | None) -> date | None:
    if value is None or value.strip().lower() in _NO_DATE:
        return None
    return date.fromisoformat(value.strip())


def _opt_dt(value: str | None):
    return parse_dt(value) if value else None


class ToolExecutor:
    def __init__(self, calendar: CalendarService) -> None:
        self._calendar = calendar

    async def execute(self, name: str, args: dict[str, Any]) -> dict:
        handler = getattr(self, f"_t_{name}", None)
        if handler is None:
            return {"ok": False, "error": f"Herramienta desconocida: {name}"}
        if name in EVENT_WRITE_TOOLS and get_settings().calendar_read_only:
            return {"ok": False, "error": READ_ONLY_ERROR}
        try:
            result = await asyncio.to_thread(self._run, handler, args)
        except (TaskNotFound, TaskRuleError, CalendarError) as exc:
            return {"ok": False, "error": str(exc)}
        except (TypeError, ValueError) as exc:
            return {"ok": False, "error": f"Argumentos inválidos: {exc}"}
        return {"ok": True, **result}

    @staticmethod
    def _run(handler, args: dict) -> dict:
        with Session(engine) as session:
            return handler(session, **args)

    # ── Tareas ─────────────────────────────────────────────────────
    def _t_list_tasks(self, s: Session, include_completed: bool = False) -> dict:
        # Pendientes y completadas van por separado para que el modelo no
        # cuente como pendiente una tarea que ya está hecha.
        result = {"pending_tasks": [task_to_dict(t) for t in task_service.list_tasks(s)]}
        if include_completed:
            done = task_service.list_tasks(s, archived=True)[:20]
            result["completed_tasks"] = [task_to_dict(t) for t in done]
        return result

    def _t_add_task(
        self, s: Session, title: str, notes=None, due_date=None, planned_date=None
    ) -> dict:
        task = task_service.create_task(
            s, title, notes, _opt_date(due_date), _opt_date(planned_date)
        )
        return {"task": task_to_dict(task)}

    def _t_update_task(self, s: Session, task_id: int, title=None, notes=None, **dates) -> dict:
        changes: dict[str, Any] = {"title": title, "notes": notes}
        for key in task_service.DATE_FIELDS:
            if key in dates:  # solo las fechas que el modelo ha mencionado
                changes[key] = _opt_date(dates.pop(key))
        if dates:
            raise TypeError(f"argumentos desconocidos: {', '.join(dates)}")
        return {"task": task_to_dict(task_service.update_task(s, int(task_id), **changes))}

    def _t_complete_task(self, s: Session, task_id: int) -> dict:
        return {"task": task_to_dict(task_service.complete_task(s, int(task_id)))}

    def _t_delete_task(self, s: Session, task_id: int) -> dict:
        task_service.delete_task(s, int(task_id))
        return {"deleted_task_id": int(task_id)}

    # ── Calendario ─────────────────────────────────────────────────
    def _t_list_events(self, s: Session, start_date: str, end_date: str) -> dict:
        start = parse_dt(f"{start_date}T00:00:00")
        end = parse_dt(f"{end_date}T00:00:00") + timedelta(days=1)
        events = self._calendar.list_events(s, start, end)
        return {"events": [event_to_dict(i, e) for i, e in events]}

    def _t_create_event(
        self, s: Session, title: str, start: str, end=None, all_day=False, location=None, notes=None
    ) -> dict:
        event_id, ev = self._calendar.create_event(
            s,
            title=title,
            start=parse_dt(start),
            end=_opt_dt(end),
            all_day=bool(all_day),
            location=location,
            notes=notes,
        )
        return {"event": event_to_dict(event_id, ev)}

    def _t_update_event(
        self, s: Session, event_id: str, title=None, start=None, end=None, location=None, notes=None
    ) -> dict:
        new_id, ev = self._calendar.update_event(
            s,
            event_id,
            title=title,
            start=_opt_dt(start),
            end=_opt_dt(end),
            location=location,
            notes=notes,
        )
        return {"event": event_to_dict(new_id, ev)}

    def _t_delete_event(self, s: Session, event_id: str) -> dict:
        ev = self._calendar.delete_event(s, event_id)
        return {"deleted_event": ev.title}
