"""Check-ins diarios: el asistente escribe primero (mañana y noche).

Aquí se reúnen los HECHOS del día (qué toca, qué vence) de forma
determinista; el LLM solo les da voz. Sin LLM se envía el texto base, así
que el check-in llega igualmente.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlmodel import Session

from app.models import Task
from app.services import task_service
from app.services.calendar_service import CalendarService
from app.timeutil import now_local, utc_naive_to_local

KINDS = ("morning", "evening")

# Lo que queda en el historial como "turno del usuario" antes del check-in.
TRIGGER = {
    "morning": "(check-in automático de la mañana)",
    "evening": "(check-in automático de la noche)",
}

INSTRUCTION = {
    "morning": (
        "Es la hora del check-in de la mañana. Escribe TÚ el mensaje de buenos días para "
        "Marcos: salúdale, pregúntale qué tal ha dormido y cómo está de energía, y "
        "cuéntale lo que tiene hoy con los datos de abajo, avisando claramente de las "
        "entregas que no se pueden posponer. No uses herramientas ni inventes nada que "
        "no esté en los datos. Máximo unas 12 líneas.\n\nDatos:\n{facts}"
    ),
    "evening": (
        "Es la hora del check-in de la noche. Escribe TÚ el mensaje para Marcos: "
        "pregúntale qué tal ha ido el día; si ha completado tareas hoy, reconóceselo con "
        "naturalidad (sin exagerar) y nómbralas; pregúntale cuáles de las pendientes ha terminado, y "
        "ofrécete a mover las que no a otro día si su entrega lo permite. Avisa de las "
        "entregas de mañana. No uses herramientas ni inventes nada que no esté en los "
        "datos. Máximo unas 12 líneas.\n\nDatos:\n{facts}"
    ),
}


@dataclass
class DayFacts:
    today: date
    events: list[str] = field(default_factory=list)
    overdue: list[Task] = field(default_factory=list)  # entrega ya pasada
    due_today: list[Task] = field(default_factory=list)
    due_tomorrow: list[Task] = field(default_factory=list)
    planned: list[Task] = field(default_factory=list)  # planificadas para hoy o arrastradas
    undated: int = 0
    completed_today: list[Task] = field(default_factory=list)  # ya marcadas como hechas hoy


def gather(session: Session, calendar: CalendarService) -> DayFacts:
    now = now_local()
    today = now.date()
    facts = DayFacts(today=today)

    for task in task_service.list_tasks(session):
        if task.due_date and task.due_date < today:
            facts.overdue.append(task)
        elif task.due_date == today:
            facts.due_today.append(task)
        elif task.due_date == today + timedelta(days=1):
            facts.due_tomorrow.append(task)
        elif task.planned_date and task.planned_date <= today:
            facts.planned.append(task)
        elif not task.due_date and not task.planned_date:
            facts.undated += 1

    for task in task_service.list_tasks(session, archived=True):
        if task.completed_at is None:
            continue
        if utc_naive_to_local(task.completed_at).date() != today:
            break  # vienen de la más reciente a la más antigua
        facts.completed_today.append(task)

    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    try:
        for _, ev in calendar.list_events(session, start, start + timedelta(days=1)):
            when = "todo el día" if ev.all_day else f"{ev.start:%H:%M}"
            facts.events.append(f"{when} {ev.title}" + (f" ({ev.location})" if ev.location else ""))
    except Exception:  # noqa: BLE001  (el check-in sale aunque falle el calendario)
        pass
    return facts


def _titles(tasks: list[Task]) -> str:
    return "\n".join(f"  • {t.title}" for t in tasks)


def facts_text(facts: DayFacts) -> str:
    """Resumen de los hechos para el LLM."""
    parts = [
        "Eventos de hoy:\n" + ("\n".join(f"  • {e}" for e in facts.events) or "  (ninguno)"),
        "Tareas con la entrega ya pasada:\n" + (_titles(facts.overdue) or "  (ninguna)"),
        "Tareas que se entregan HOY (no se pueden posponer):\n"
        + (_titles(facts.due_today) or "  (ninguna)"),
        "Tareas que se entregan MAÑANA (no se pueden posponer más allá):\n"
        + (_titles(facts.due_tomorrow) or "  (ninguna)"),
        "Otras tareas planificadas para hoy:\n" + (_titles(facts.planned) or "  (ninguna)"),
        f"Tareas sin fecha: {facts.undated}",
        "Tareas que ya ha completado hoy:\n" + (_titles(facts.completed_today) or "  (ninguna)"),
    ]
    return "\n".join(parts)


def fallback_text(kind: str, facts: DayFacts) -> str:
    """Mensaje que se envía si no hay LLM o falla."""
    if kind == "morning":
        lines = ["☀️ Buenos días, Marcos. ¿Qué tal has dormido?"]
        if facts.events:
            lines += ["", "📅 Hoy tienes:"] + [f"  • {e}" for e in facts.events]
    else:
        lines = ["🌙 ¿Qué tal ha ido el día, Marcos?"]
        if facts.completed_today:
            lines += ["", "🎉 Hoy has completado:", _titles(facts.completed_today)]

    if facts.overdue:
        lines += ["", "🔴 Con la entrega ya pasada:", _titles(facts.overdue)]
    if facts.due_today:
        lines += ["", "⚠️ Se entregan hoy, no se pueden posponer:", _titles(facts.due_today)]
    if facts.planned:
        lines += ["", "✅ Planificadas para hoy:", _titles(facts.planned)]
    if facts.due_tomorrow:
        lines += ["", "⏳ La entrega es mañana, no se puede posponer más:", _titles(facts.due_tomorrow)]

    has_tasks = facts.overdue or facts.due_today or facts.planned or facts.due_tomorrow
    if not has_tasks:
        lines += ["", "No tienes nada con fecha para hoy."]
        if facts.undated:
            lines.append(f"Te quedan {facts.undated} tareas sin fecha por si quieres adelantar algo.")
    elif kind == "morning":
        lines += ["", "¿Cómo te ves de energía para hacerlas? Si vas justo, miro qué se puede mover."]
    else:
        lines += ["", "¿Cuáles has terminado? Las que no, las muevo a otro día si la entrega lo permite."]
    return "\n".join(lines)
