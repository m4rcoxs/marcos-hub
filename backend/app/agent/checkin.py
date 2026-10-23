"""Check-ins diarios: el asistente escribe primero (mañana y noche).

Aquí se reúnen los HECHOS del día (qué toca, qué vence) de forma
determinista; el LLM solo les da voz. Sin LLM se envía el texto base, así
que el check-in llega igualmente.
"""

import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlmodel import Session

from app.agent.prompts import human_day
from app.models import Task
from app.services import habit_service, task_service
from app.services.calendar_service import CalendarService
from app.timeutil import now_local, utc_naive_to_local

KINDS = ("morning", "evening")  # los que salen solos cada día (el domingo, el de
# la noche se convierte en el resumen semanal: ver ``kind_for``)

# Lo que queda en el historial como "turno del usuario" antes del check-in.
TRIGGER = {
    "morning": "(check-in automático de la mañana)",
    "evening": "(check-in automático de la noche)",
    "weekly": "(resumen de la semana)",
}

# Un evento del calendario de Apple es un examen si su título lleva una de
# estas palabras (sin tildes ni mayúsculas): "Examen de Física", "Parcial 2"…
EXAM_WORDS = re.compile(r"\b(examen|examenes|parcial|parciales|recuperacion)\b")

INSTRUCTION = {
    "morning": (
        "Es la hora del check-in de la mañana. Escribe TÚ el mensaje de buenos días para "
        "Marcos: salúdale y cuéntale lo que tiene hoy con los datos de abajo, avisando claramente de las "
        "entregas que no se pueden posponer. No le preguntes por el sueño ni por la "
        "energía: justo después le llegan unos botones para marcarlo. No uses "
        "herramientas ni inventes nada que no esté en los datos. Máximo unas 12 líneas.\n\nDatos:\n{facts}"
    ),
    "evening": (
        "Es la hora del check-in de la noche. Escribe TÚ el mensaje para Marcos: "
        "pregúntale qué tal ha ido el día; si ha completado tareas hoy, reconóceselo con "
        "naturalidad (sin exagerar) y nómbralas; pregúntale cuáles de las pendientes ha terminado, y "
        "ofrécete a mover las que no a otro día si su entrega lo permite. Avisa de las "
        "entregas de mañana. No le preguntes por sus hábitos: justo después le llegan "
        "unos botones para marcarlos. No uses herramientas ni inventes nada que no esté "
        "en los datos. Máximo unas 12 líneas.\n\nDatos:\n{facts}"
    ),
    "weekly": (
        "Toca el resumen de la semana. Escribe TÚ el mensaje para Marcos: pregúntale "
        "en una frase qué tal la semana; luego destaca lo más grande que ha hecho, que "
        "son sus entregas y exámenes, y reconóceselo con naturalidad (sin exagerar). No "
        "enumeres tareas sueltas: como mucho di cuántas más ha completado. Después "
        "cuéntale lo que tiene por delante, separado en exámenes, entregas y tareas, con "
        "el día de cada cosa, y avisa de lo más urgente. Termina con una o dos frases "
        "sobre sus hábitos (qué anillos ha cerrado, alguna racha que merezca la pena) y "
        "su energía media, sin juzgarle. Si un apartado está vacío, sáltatelo. No uses herramientas ni inventes nada que no esté en los datos. "
        "Máximo unas 16 líneas.\n\nDatos:\n{facts}"
    ),
}


def kind_for(kind: str, today: date) -> str:
    """El check-in automático que toca: el domingo por la noche, en vez del de
    cada día, el resumen semanal (el botón "Resumen" sigue dando el diario)."""
    return "weekly" if kind == "evening" and today.weekday() == 6 else kind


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
        lines = ["☀️ Buenos días, Marcos."]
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
        lines += ["", "Si vas justo de energía, dímelo y miro qué se puede mover."]
    else:
        lines += ["", "¿Cuáles has terminado? Las que no, las muevo a otro día si la entrega lo permite."]
    return "\n".join(lines)


# ── Resumen de la semana ────────────────────────────────────────────
@dataclass
class WeekFacts:
    """Lo grande de esta semana (de lunes a hoy) y lo que viene (de mañana
    al domingo siguiente: el domingo, exactamente la semana que viene)."""

    today: date
    until: date  # último día de "lo que viene"
    exams_done: list[str] = field(default_factory=list)
    deliveries_done: list[Task] = field(default_factory=list)
    other_done: int = 0  # tareas sin entrega completadas: solo se cuentan
    overdue: list[Task] = field(default_factory=list)  # entregas pendientes de hoy o antes
    exams_next: list[str] = field(default_factory=list)
    deliveries_next: list[Task] = field(default_factory=list)
    tasks_next: list[Task] = field(default_factory=list)  # sin entrega, planificadas
    habits: list[str] = field(default_factory=list)  # "Leer: 5 de 5 días (anillo cerrado)…"
    mood_average: float | None = None


def _plain(text: str) -> str:
    """Minúsculas y sin tildes, para buscar palabras."""
    return "".join(c for c in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(c) != "Mn")


def is_exam(title: str) -> bool:
    return bool(EXAM_WORDS.search(_plain(title)))


def gather_week(session: Session, calendar: CalendarService) -> WeekFacts:
    now = now_local()
    today = now.date()
    monday = today - timedelta(days=today.weekday())
    tomorrow = today + timedelta(days=1)
    week = WeekFacts(today=today, until=monday + timedelta(days=13))

    for task in task_service.list_tasks(session, archived=True):
        if task.completed_at is None:
            continue
        if utc_naive_to_local(task.completed_at).date() < monday:
            break  # vienen de la más reciente a la más antigua
        if task.due_date:
            week.deliveries_done.append(task)
        else:
            week.other_done += 1

    for task in task_service.list_tasks(session):
        if task.due_date:
            if task.due_date < tomorrow:
                week.overdue.append(task)
            elif task.due_date <= week.until:
                week.deliveries_next.append(task)
        elif task.planned_date and tomorrow <= task.planned_date <= week.until:
            week.tasks_next.append(task)
    week.deliveries_next.sort(key=lambda t: t.due_date)
    week.tasks_next.sort(key=lambda t: t.planned_date)

    report, week.mood_average = habit_service.week_report(session, today)
    for habit, count, run in report:
        line = f"{habit.name}: {count} de {habit.goal} días"
        if count >= habit.goal:
            line += " (anillo cerrado)"
        if run >= 3:
            line += f", racha de {run} días seguidos"
        week.habits.append(line)

    start = now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=today.weekday())
    try:
        for _, ev in calendar.list_events(session, start, start + timedelta(days=14)):
            if not is_exam(ev.title):
                continue
            day = ev.start.date()
            when = human_day(day, today) + ("" if ev.all_day else f" a las {ev.start:%H:%M}")
            if day <= today:
                week.exams_done.append(ev.title)
            else:
                week.exams_next.append(f"{ev.title} ({when})")
    except Exception:  # noqa: BLE001  (el resumen sale aunque falle el calendario)
        pass
    return week


def _with_day(tasks: list[Task], attr: str, today: date) -> str:
    """Títulos con su día ("• Práctica de redes (jueves 29 de octubre (en 4 días))")."""
    return "\n".join(f"  • {t.title} ({human_day(getattr(t, attr), today)})" for t in tasks)


def _bullets(items: list[str]) -> str:
    return "\n".join(f"  • {item}" for item in items)


def week_text(week: WeekFacts) -> str:
    """Resumen de la semana para el LLM."""
    done = "Exámenes que ha hecho esta semana:\n" + (_bullets(week.exams_done) or "  (ninguno)")
    done += "\nEntregas que ha completado esta semana:\n" + (_titles(week.deliveries_done) or "  (ninguna)")
    done += f"\nOtras tareas completadas esta semana (no las nombres): {week.other_done}"
    ahead = f"Lo que viene, de mañana al {human_day(week.until, week.today)}:"
    ahead += "\nExámenes:\n" + (_bullets(week.exams_next) or "  (ninguno)")
    ahead += "\nEntregas:\n" + (_with_day(week.deliveries_next, "due_date", week.today) or "  (ninguna)")
    ahead += "\nTareas planificadas:\n" + (_with_day(week.tasks_next, "planned_date", week.today) or "  (ninguna)")
    late = "Entregas pendientes con la fecha ya pasada o de hoy:\n" + (
        _with_day(week.overdue, "due_date", week.today) or "  (ninguna)"
    )
    habits = "Hábitos esta semana:\n" + (_bullets(week.habits) or "  (ninguno)")
    habits += "\nEnergía media de la semana (1 = sin ganas de nada, 5 = enérgico): " + (
        f"{week.mood_average:g}".replace(".", ",") if week.mood_average is not None else "no la ha apuntado"
    )
    return "\n\n".join([done, ahead, late, habits])


def week_fallback(week: WeekFacts) -> str:
    """Resumen de la semana si no hay LLM o falla."""
    lines = ["📊 ¿Qué tal ha ido la semana, Marcos?"]
    big = [f"Examen: {e}" for e in week.exams_done] + [f"Entrega: {t.title}" for t in week.deliveries_done]
    if big:
        lines += ["", "🏆 Lo más grande de esta semana:", _bullets(big)]
        if week.other_done:
            lines.append(f"Y {week.other_done} tareas más completadas. ¡Bien hecho!")
    elif week.other_done:
        lines += ["", f"🏆 Esta semana has completado {week.other_done} tareas."]

    if week.overdue:
        lines += ["", "🔴 Entregas pendientes con la fecha ya pasada o de hoy:"]
        lines.append(_with_day(week.overdue, "due_date", week.today))
    if week.exams_next or week.deliveries_next or week.tasks_next:
        lines += ["", "📅 La semana que viene:"]
        if week.exams_next:
            lines += ["📝 Exámenes:", _bullets(week.exams_next)]
        if week.deliveries_next:
            lines += ["📦 Entregas:", _with_day(week.deliveries_next, "due_date", week.today)]
        if week.tasks_next:
            lines += ["✅ Tareas:", _with_day(week.tasks_next, "planned_date", week.today)]
    else:
        lines += ["", "📅 La semana que viene no tienes exámenes, entregas ni tareas con fecha."]
    if week.habits:
        lines += ["", "⭕️ Tus hábitos esta semana:", _bullets(week.habits)]
    if week.mood_average is not None:
        lines.append(f"⚡️ Energía media: {week.mood_average:g} de 5".replace(".", ","))
    return "\n".join(lines)


def compose(kind: str, session: Session, calendar: CalendarService) -> tuple[str, str]:
    """(datos para la IA, mensaje si no hay IA) del check-in `kind`."""
    if kind == "weekly":
        week = gather_week(session, calendar)
        return week_text(week), week_fallback(week)
    facts = gather(session, calendar)
    return facts_text(facts), fallback_text(kind, facts)
