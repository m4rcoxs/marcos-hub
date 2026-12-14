"""Check-ins: el asistente escribe primero (el plan de la mañana y, el
domingo por la noche, el resumen de la semana).

Aquí se reúnen los HECHOS del día (qué toca, qué vence) de forma
determinista; el LLM solo les da voz. Sin LLM se envía el texto base, así
que el check-in llega igualmente.

Los automáticos (`run_due`, cada vuelta del cron) son AVISOS del HUB: se
guardan en el panel de avisos de la web y llegan al móvil como
notificación (`notify_service`). Por Telegram solo salen si ningún
dispositivo ha activado los avisos, para que no se pierdan. `/hoy` y
compañía en Telegram siguen contestando allí mismo.
"""

import asyncio
import logging
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING

from sqlmodel import Session

from app.agent.llm import LLMClient
from app.agent.prompts import build_system_prompt, human_day
from app.agent.runner import run_agent
from app.agent.tools import ToolExecutor
from app.config import get_settings
from app.db import engine
from app.kv import kv_get, kv_set
from app.models import Task
from app.services import habit_service, notify_service, school_service, task_service
from app.services.calendar_service import CalendarService
from app.timeutil import now_local, to_utc_naive

if TYPE_CHECKING:
    from app.integrations.telegram import TelegramBot

log = logging.getLogger(__name__)

KINDS = ("morning", "evening")  # los que salen solos: el de la mañana cada día y
# el de la noche solo el domingo, como resumen semanal (ver ``kind_for``)
# Si el cron se retrasa, el check-in aún sale dentro de este margen.
GRACE = timedelta(hours=2)
TITLES = {"morning": "☀️ Tu plan de hoy", "evening": "🌙 ¿Qué tal el día?", "weekly": "📊 Tu semana"}

AHEAD_DAYS = 14  # cuánto mira hacia delante el de la mañana para proponer qué adelantar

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
        "Es la hora del check-in de la mañana: es el único mensaje que Marcos recibe en el día, "
        "así que tiene que servirle. Escribe TÚ el mensaje de buenos días, corto (unas 8 líneas):\n"
        "1. Lo que tiene hoy, avisando claro de lo que no se puede posponer. Si hoy no tiene "
        "nada, dilo en media frase, sin más.\n"
        "2. Un plan para hoy: mira los exámenes y entregas de los próximos días y dile qué le "
        "conviene adelantar hoy y cuánto rato, más o menos. Para ver qué le va a costar más, "
        "ten en cuenta los días que faltan, que un examen pide varios días de estudio y una "
        "entrega suele ir más rápida, y cómo va en esa asignatura según sus notas (si va "
        "flojo o necesita mucha nota para aprobar, más prioridad). Dile en pocas palabras "
        "por qué lo ves así. Si hoy ya va cargado, el plan es sacar lo de hoy. Si no hay "
        "nada próximo, puedes proponerle una de sus tareas sin fecha; si tampoco hay, no "
        "rellenes.\n"
        "No le preguntes por el sueño: lo marca aparte con un botón. No uses "
        "herramientas ni inventes nada que no esté en los datos.\n\nDatos:\n{facts}"
    ),
    # «¿Qué hago ahora?» de Inicio (lo pidió Marcos: que la IA trabaje dentro
    # de la app sin tener que hablarle). Lo mismo que mira el plan de la
    # mañana, pero para este momento y mucho más corto.
    "now": (
        "Marcos ha tocado «¿Qué hago ahora?» en la web. Mira la hora que es y dile en 1 o 2 "
        "frases cortas qué le conviene hacer AHORA y durante cuánto rato, y en pocas palabras "
        "por qué (lo que vence antes, un examen cerca, cómo va en esa asignatura). Una sola "
        "cosa, la más importante. Si es muy tarde o no tiene nada pendiente, díselo y que "
        "descanse. No saludes, no uses herramientas ni inventes nada que no esté en los "
        "datos.\n\nDatos:\n{facts}"
    ),
    "evening": (
        "Es la hora del check-in de la noche. Escribe TÚ el mensaje para Marcos: "
        "pregúntale qué tal ha ido el día; si ha completado tareas hoy, reconóceselo con "
        "naturalidad (sin exagerar) y nómbralas; pregúntale cuáles de las pendientes ha terminado, y "
        "ofrécete a mover las que no a otro día si su entrega lo permite. Avisa de las "
        "entregas de mañana. No le preguntes por sus hábitos: debajo del mensaje van "
        "unos botones para marcarlos. No uses herramientas ni inventes nada que no esté "
        "en los datos. Máximo unas 10 líneas.\n\nDatos:\n{facts}"
    ),
    "weekly": (
        "Toca el resumen de la semana. Escribe TÚ el mensaje para Marcos: empieza con "
        "una frase sobre cómo ha ido la semana; luego destaca lo más grande que ha hecho, que "
        "son sus entregas y exámenes, y reconóceselo con naturalidad (sin exagerar). No "
        "enumeres tareas sueltas: como mucho di cuántas más ha completado. Después "
        "cuéntale lo que tiene por delante, separado en exámenes, entregas y tareas, con "
        "el día de cada cosa, y avisa de lo más urgente. Termina con una frase "
        "sobre sus hábitos (qué anillos ha cerrado, alguna racha que merezca la pena), "
        "sin juzgarle. Si un apartado está vacío, sáltatelo. No uses herramientas ni inventes nada que no esté en los datos. "
        "Máximo unas 16 líneas.\n\nDatos:\n{facts}"
    ),
}


def kind_for(kind: str, today: date) -> str | None:
    """El check-in automático que toca (None = ninguno). Por la noche solo sale
    el domingo, y es el resumen semanal: Marcos recibía demasiados mensajes.
    El botón "Resumen" sigue dando el de la noche cuando él lo pide."""
    if kind == "evening":
        return "weekly" if today.weekday() == 6 else None
    return kind


@dataclass
class DayFacts:
    today: date
    events: list[str] = field(default_factory=list)
    overdue: list[Task] = field(default_factory=list)  # entrega ya pasada
    due_today: list[Task] = field(default_factory=list)
    due_tomorrow: list[Task] = field(default_factory=list)
    planned: list[Task] = field(default_factory=list)  # planificadas para hoy o arrastradas
    undated: list[Task] = field(default_factory=list)
    completed_today: list[Task] = field(default_factory=list)  # ya marcadas como hechas hoy
    # Lo que viene después de mañana (hasta AHEAD_DAYS), para proponer qué adelantar.
    exams_ahead: list[str] = field(default_factory=list)  # "Examen de Física (jueves 10 de diciembre (en 3 días))"
    deliveries_ahead: list[Task] = field(default_factory=list)
    grades: list[str] = field(default_factory=list)  # cómo va en cada asignatura con notas


def gather(session: Session, calendar: CalendarService) -> DayFacts:
    now = now_local()
    today = now.date()
    facts = DayFacts(today=today)
    horizon = today + timedelta(days=AHEAD_DAYS)

    for task in task_service.list_tasks(session):
        if task.due_date and task.due_date < today:
            facts.overdue.append(task)
        elif task.due_date == today:
            facts.due_today.append(task)
        elif task.due_date == today + timedelta(days=1):
            facts.due_tomorrow.append(task)
        elif task.planned_date and task.planned_date <= today:
            facts.planned.append(task)
        elif task.due_date and task.due_date <= horizon:
            facts.deliveries_ahead.append(task)
        elif not task.due_date and not task.planned_date:
            facts.undated.append(task)
    facts.deliveries_ahead.sort(key=lambda t: t.due_date)

    # Solo las de hoy: el historial entero crece sin parar y aquí no hace falta.
    facts.completed_today = task_service.list_tasks(session, archived=True, completed_since=to_utc_naive(today))
    facts.grades = grade_lines(session)

    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    try:
        for _, ev in calendar.list_events(session, start, start + timedelta(days=AHEAD_DAYS + 1)):
            day = ev.start.date()
            if day == today:
                when = "todo el día" if ev.all_day else f"{ev.start:%H:%M}"
                facts.events.append(f"{when} {ev.title}" + (f" ({ev.location})" if ev.location else ""))
            elif day > today and is_exam(ev.title):
                facts.exams_ahead.append(f"{ev.title} ({human_day(day, today)})")
    except Exception:  # noqa: BLE001  (el check-in sale aunque falle el calendario)
        pass
    return facts


def _grade(value: float) -> str:
    return f"{value:g}".replace(".", ",")


def grade_lines(session: Session) -> list[str]:
    """Cómo va en cada asignatura que ya tiene alguna nota, para que la IA
    sepa qué le cuesta más ("Física: va con un 4,2; necesita un 6,5 en Final")."""
    lines = []
    for subject in school_service.list_subjects(session):
        if subject["final_grade"] is None:
            continue
        line = f"{subject['name']}: va con un {_grade(subject['final_grade'])} de media hasta ahora"
        needed = subject["needed_to_pass"]
        if needed:
            exam = next((e["name"] for e in subject["exams"] if e["id"] == needed["exam_id"]), "el que falta")
            if needed["grade"] > 10:
                line += f"; no le llega para aprobar ni con un 10 en {exam}"
            elif needed["grade"] > 0:
                line += f"; necesita un {_grade(needed['grade'])} en {exam} para aprobar"
        lines.append(line)
    return lines


def _titles(tasks: list[Task]) -> str:
    return "\n".join(f"  • {t.title}" + (f" (hasta las {t.due_time})" if t.due_time else "") for t in tasks)


def facts_text(facts: DayFacts) -> str:
    """Resumen de los hechos para el LLM."""
    parts = [
        "Eventos de hoy:\n" + ("\n".join(f"  • {e}" for e in facts.events) or "  (ninguno)"),
        "Tareas con la entrega ya pasada:\n" + (_titles(facts.overdue) or "  (ninguna)"),
        "Tareas que se entregan HOY (no se pueden posponer):\n"
        + (_titles(facts.due_today) or "  (ninguna)"),
        "Tareas que se entregan MAÑANA (no se pueden posponer más allá):\n"
        + (_titles(facts.due_tomorrow) or "  (ninguna)"),
        "Otras tareas planificadas para hoy:\n"
        + (
            "\n".join(
                f"  • {t.title}" + (f" (entrega {human_day(t.due_date, facts.today)})" if t.due_date else "")
                for t in facts.planned
            )
            or "  (ninguna)"
        ),
        "Tareas que ya ha completado hoy:\n" + (_titles(facts.completed_today) or "  (ninguna)"),
        f"\nLo que viene después de mañana (hasta {AHEAD_DAYS} días):",
        "Exámenes (de su calendario):\n" + (_bullets(facts.exams_ahead) or "  (ninguno)"),
        "Entregas:\n" + (_with_day(facts.deliveries_ahead, "due_date", facts.today) or "  (ninguna)"),
        "Cómo va en sus asignaturas (notas de exámenes sobre 10):\n" + (_bullets(facts.grades) or "  (aún sin notas)"),
        f"Tareas sin fecha ({len(facts.undated)}):\n" + (_titles(facts.undated[:5]) or "  (ninguna)"),
    ]
    return "\n".join(parts)


def fallback_text(kind: str, facts: DayFacts) -> str:
    """Mensaje que se envía si no hay LLM o falla."""
    if kind == "now":
        return now_fallback(facts)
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
    ahead = facts.exams_ahead + [f"{t.title} ({human_day(t.due_date, facts.today)})" for t in facts.deliveries_ahead]
    if kind == "morning" and ahead:
        lines += ["", "📌 Lo próximo, por si quieres adelantar:", _bullets(ahead[:4])]
    if not has_tasks:
        lines += ["", "No tienes nada con fecha para hoy."]
        if facts.undated and not ahead:
            lines.append(f"Te quedan {len(facts.undated)} tareas sin fecha por si quieres adelantar algo.")
    elif kind == "morning":
        lines += ["", "Si vas justo, dímelo y miro qué se puede mover."]
    else:
        lines += ["", "¿Cuáles has terminado? Las que no, las muevo a otro día si la entrega lo permite."]
    return "\n".join(lines)


def now_fallback(facts: DayFacts) -> str:
    """«¿Qué hago ahora?» sin IA: lo primero que vence."""
    if facts.overdue:
        return f"Lo primero: {facts.overdue[0].title}, que ya tenía que estar entregado."
    if facts.due_today:
        return f"Ahora toca {facts.due_today[0].title}: se entrega hoy."
    if facts.planned:
        return f"Ahora toca {facts.planned[0].title}, que lo tenías pensado para hoy."
    if facts.due_tomorrow:
        return f"Adelanta {facts.due_tomorrow[0].title}: se entrega mañana."
    ahead = facts.exams_ahead + [f"{t.title} ({human_day(t.due_date, facts.today)})" for t in facts.deliveries_ahead]
    if ahead:
        return f"Puedes adelantar {ahead[0]}."
    if facts.undated:
        return f"Puedes avanzar con {facts.undated[0].title}."
    return "No tienes nada pendiente: aprovecha para descansar."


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

    for task in task_service.list_tasks(session, archived=True, completed_since=to_utc_naive(monday)):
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

    for habit, count, run in habit_service.week_report(session, today):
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
    return "\n".join(
        f"  • {t.title} ({human_day(getattr(t, attr), today)}"
        + (f", hasta las {t.due_time})" if attr == "due_date" and t.due_time else ")")
        for t in tasks
    )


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
    return "\n".join(lines)


def compose(kind: str, session: Session, calendar: CalendarService) -> tuple[str, str]:
    """(datos para la IA, mensaje si no hay IA) del check-in `kind`."""
    if kind == "weekly":
        week = gather_week(session, calendar)
        return week_text(week), week_fallback(week)
    facts = gather(session, calendar)
    return facts_text(facts), fallback_text(kind, facts)


# ── Escribirlos y enviarlos ─────────────────────────────────────────
def _compose(kind: str, calendar: CalendarService) -> tuple[str, str]:
    with Session(engine) as session:
        return compose(kind, session, calendar)


def _system_prompt(calendar: CalendarService, channel: str) -> str:
    with Session(engine) as session:
        return build_system_prompt(session, calendar, channel=channel)


async def write(kind: str, llm: LLMClient | None, calendar: CalendarService, channel: str = "notice") -> str:
    """El texto del check-in `kind`: la IA lo escribe con los hechos; si no
    hay IA o falla, el texto base."""
    facts, fallback = await asyncio.to_thread(_compose, kind, calendar)
    if llm is None:
        return fallback
    system_prompt = await asyncio.to_thread(_system_prompt, calendar, channel)
    history = [{"role": "user", "content": INSTRUCTION[kind].format(facts=facts)}]
    async for event in run_agent(llm, ToolExecutor(calendar), system_prompt, history):
        if event["type"] == "message":
            return event["content"] or fallback
        if event["type"] == "error":
            log.error("Check-in (%s): la IA falló: %s", kind, event["message"])
            break
    return fallback


def _scheduled(kind: str, now: datetime) -> datetime | None:
    raw = getattr(get_settings(), f"checkin_{kind}").strip()
    if not raw:
        return None
    try:
        hour, minute = (int(part) for part in raw.split(":"))
        return now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    except ValueError:
        log.error("Hora de check-in inválida (%s): usa HH:MM", raw)
        return None


def _publish(kind: str, text: str, day: date) -> int:
    """Guarda y envía el aviso. Devuelve cuántos dispositivos tenían los avisos activados."""
    with Session(engine) as session:
        devices = notify_service.device_count(session)
        notify_service.publish(session, kind, TITLES[kind], text, day)
    return devices


async def run_due(
    llm: LLMClient | None, calendar: CalendarService, telegram: "TelegramBot | None" = None
) -> list[str]:
    """Envía los check-ins cuya hora ha llegado y aún no han salido hoy. Es
    idempotente: el cron lo llama cada diez minutos."""
    sent: list[str] = []
    now = now_local()
    today = now.date()
    for kind in KINDS:
        scheduled = _scheduled(kind, now)
        if scheduled is None or not (scheduled <= now < scheduled + GRACE):
            continue
        actual = kind_for(kind, today)
        if actual is None:  # entre semana no sale nada por la noche
            continue
        key = f"checkin.{kind}"
        if await asyncio.to_thread(kv_get, key) == today.isoformat():
            continue
        try:
            text = await write(actual, llm, calendar)
            devices = await asyncio.to_thread(_publish, actual, text, today)
            await asyncio.to_thread(kv_set, key, today.isoformat())
            sent.append(kind)
        except Exception as exc:  # noqa: BLE001  (se reintenta en la siguiente vuelta)
            log.error("No se pudo enviar el check-in (%s): %s", kind, exc)
            continue
        # Nadie ha activado los avisos todavía: que llegue también por Telegram, como antes.
        if devices == 0 and telegram is not None and telegram.chat_id:
            try:
                await telegram.deliver(actual, text, habits=kind)
            except Exception as exc:  # noqa: BLE001  (el aviso ya está en el panel: no se repite)
                log.error("Telegram: no se pudo enviar el check-in (%s): %s", kind, exc)
    return sent
