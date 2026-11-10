"""Herramientas que el LLM puede invocar.

Cada herramienta llama a los MISMOS servicios que usa la API REST, así que
el resultado es idéntico a hacerlo a mano en la UI (incluido el aviso SSE
que refresca el frontend).
"""

import asyncio
import unicodedata
from datetime import date, timedelta
from typing import Any

from sqlmodel import Session

from app.config import get_settings
from app.db import engine
from app.integrations.calendar.base import CalendarError, EventData
from app.models import Task
from app.services import habit_service, news_service, school_service, subscription_service, task_service
from app.services.calendar_service import CalendarService
from app.services.habit_service import HabitNotFound, HabitRuleError
from app.services.school_service import SchoolNotFound
from app.services.subscription_service import SubscriptionNotFound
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
    "list_subscriptions": "Consultando suscripciones",
    "add_subscription": "Añadiendo suscripción",
    "update_subscription": "Editando suscripción",
    "delete_subscription": "Borrando suscripción",
    "list_grades": "Consultando notas",
    "add_grade": "Apuntando nota",
    "news_headlines": "Leyendo las noticias",
    "log_habit": "Apuntando hábito",
    "log_mood": "Apuntando energía",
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
    "add_subscription": "suscripción añadida",
    "update_subscription": "suscripción actualizada",
    "delete_subscription": "suscripción borrada",
    "add_grade": "nota apuntada",
    "log_habit": "hábito apuntado",
    "log_mood": "energía apuntada",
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
_PERIOD = {"type": "string", "enum": ["month", "year"], "description": "Cada cuánto se paga: month o year"}
_EUROS = {"type": "number", "description": "Importe en euros"}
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
        "Añade una tarea. Con due_date es una entrega (sale en el calendario y en Próximos).",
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
            "in_progress": {"type": "boolean", "description": "true = la está haciendo ya"},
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
    _fn("list_subscriptions", "Lista las suscripciones con su precio y el gasto total al mes y al año.", {}, []),
    _fn(
        "add_subscription",
        "Añade una suscripción. Si no dice cada cuánto se paga, es al mes.",
        {"name": _STR, "amount": _EUROS, "period": _PERIOD},
        ["name", "amount"],
    ),
    _fn(
        "update_subscription",
        "Cambia el nombre, el precio o el periodo de una suscripción.",
        {"subscription_id": _INT, "name": _STR, "amount": _EUROS, "period": _PERIOD},
        ["subscription_id"],
    ),
    _fn("delete_subscription", "Elimina una suscripción.", {"subscription_id": _INT}, ["subscription_id"]),
    _fn("list_grades", "Lista las asignaturas con sus exámenes, notas y nota final.", {}, []),
    _fn(
        "add_grade",
        "Apunta un examen con su nota (sobre 10) en una asignatura. Si la asignatura "
        "no existe, se crea. weight = % que pesa en la nota final, solo si lo dice.",
        {
            "subject": {"type": "string", "description": "Nombre de la asignatura"},
            "exam": {"type": "string", "description": "Nombre del examen, ej. Parcial 1"},
            "grade": {"type": "number", "description": "Nota sobre 10"},
            "weight": {"type": "number", "description": "% de la nota final"},
        },
        ["subject", "exam", "grade"],
    ),
    _fn(
        "news_headlines",
        "Titulares de las noticias del día (las de la sección Noticias) y, aparte, los de ciberseguridad e IA, "
        "su campo (algunos en inglés: cuéntaselos en español).",
        {},
        [],
    ),
    _fn(
        "log_habit",
        "Marca (o desmarca con done=false) un hábito como cumplido un día. Sin date, hoy.",
        {"habit": {"type": "string", "description": "Nombre o parte del nombre"}, "done": {"type": "boolean"}, "date": _DATE},
        ["habit"],
    ),
    _fn(
        "log_mood",
        "Apunta su energía y ánimo del día: 1 = sin ganas de nada, 5 = enérgico. Sin date, hoy.",
        {"value": {"type": "integer", "minimum": 1, "maximum": 5}, "date": _DATE},
        ["value"],
    ),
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
        "in_progress": task.in_progress,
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
        except (
            TaskNotFound, TaskRuleError, CalendarError, SchoolNotFound, SubscriptionNotFound,
            HabitNotFound, HabitRuleError,
        ) as exc:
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
            done = task_service.list_tasks(s, archived=True, limit=20)
            result["completed_tasks"] = [task_to_dict(t) for t in done]
        return result

    def _t_add_task(
        self, s: Session, title: str, notes=None, due_date=None, planned_date=None
    ) -> dict:
        task = task_service.create_task(
            s, title, notes, _opt_date(due_date), _opt_date(planned_date)
        )
        return {"task": task_to_dict(task)}

    def _t_update_task(
        self, s: Session, task_id: int, title=None, notes=None, in_progress=None, **dates
    ) -> dict:
        changes: dict[str, Any] = {"title": title, "notes": notes, "in_progress": in_progress}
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

    # ── Suscripciones ──────────────────────────────────────────────
    def _t_list_subscriptions(self, s: Session) -> dict:
        return subscription_service.summary(s)

    def _t_add_subscription(self, s: Session, name: str, amount: float, period: str = "month") -> dict:
        return subscription_service.create(s, _name(name), _amount(amount), _period(period))

    def _t_update_subscription(self, s: Session, subscription_id: int, name=None, amount=None, period=None) -> dict:
        changes: dict[str, Any] = {}
        if name is not None:
            changes["name"] = _name(name)
        if amount is not None:
            changes["amount"] = _amount(amount)
        if period is not None:
            changes["period"] = _period(period)
        return subscription_service.update(s, int(subscription_id), **changes)

    def _t_delete_subscription(self, s: Session, subscription_id: int) -> dict:
        return subscription_service.delete(s, int(subscription_id))

    # ── Notas ──────────────────────────────────────────────────────
    def _t_list_grades(self, s: Session) -> dict:
        return {"subjects": school_service.list_subjects(s)}

    def _t_add_grade(self, s: Session, subject: str, exam: str, grade: float, weight=None) -> dict:
        grade = _in_range(grade, 10, "La nota")
        weight = None if weight is None else _in_range(weight, 100, "El peso")
        wanted = _name(subject)
        # La asignatura se busca sin distinguir mayúsculas ni tildes.
        found = next(
            (x for x in school_service.list_subjects(s) if _fold(x["name"]) == _fold(wanted)), None
        )
        subject_id = found["id"] if found else school_service.create_subject(s, wanted)["id"]
        return {"subject": school_service.add_exam(s, subject_id, exam.strip(), grade, weight)}

    # ── Noticias ───────────────────────────────────────────────────
    def _t_news_headlines(self, s: Session) -> dict:
        digest = news_service.load_digest()
        if not digest or not digest.get("items"):
            return {"headlines": [], "note": "Aún no hay noticias: se preparan cada mañana."}
        return {
            "date": digest.get("date"),
            "headlines": [{"category": i["category"], "title": i["title"]} for i in digest["items"]],
            "cybersecurity_and_ai": [{"source": i["source"], "title": i["title"]} for i in digest.get("field", [])],
        }

    # ── Hábitos ────────────────────────────────────────────────────
    def _t_log_habit(self, s: Session, habit: str, done: bool = True, date=None) -> dict:
        found = habit_service.find(s, habit)
        day = _opt_date(date) or habit_service.today()
        habit_service.set_done(s, found.id, day, bool(done))
        return {"habit": found.name, "date": day.isoformat(), "done": bool(done)}

    def _t_log_mood(self, s: Session, value: int, date=None) -> dict:
        day = _opt_date(date) or habit_service.today()
        habit_service.set_mood(s, day, int(value))
        return {"date": day.isoformat(), "energy": int(value)}


def _name(value: str) -> str:
    value = (value or "").strip()
    if not value:
        raise ValueError("el nombre no puede estar vacío")
    return value[:120]


def _amount(value) -> float:
    return round(_in_range(value, 100_000, "El importe"), 2)


def _in_range(value, top: float, what: str) -> float:
    number = float(value)
    if not 0 <= number <= top:
        raise ValueError(f"{what} debe estar entre 0 y {top:g}")
    return number


def _period(value: str) -> str:
    value = (value or "month").strip().lower()
    aliases = {"mes": "month", "mensual": "month", "año": "year", "anual": "year", "ano": "year"}
    value = aliases.get(value, value)
    if value not in subscription_service.PERIODS:
        raise ValueError("el periodo debe ser month o year")
    return value


def _fold(text: str) -> str:
    """Para comparar nombres sin tildes ni mayúsculas ("matemáticas" = "Matematicas")."""
    plain = unicodedata.normalize("NFD", text.strip().lower())
    return "".join(c for c in plain if unicodedata.category(c) != "Mn")
