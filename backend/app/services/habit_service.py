"""Hábitos (anillos que se cierran al cumplirlos `goal` días de la semana) y
la energía/ánimo de cada día, del 1 al 5.

Lo usan la sección Hábitos de la web, el asistente y los check-ins de
Telegram, que preguntan cada hábito en su momento (`ask`)."""

import unicodedata
from datetime import date, timedelta

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, func, select

from app.event_bus import bus
from app.kv import kv_get, kv_set
from app.models import TASK_COLORS, Habit, HabitCheck, Mood
from app.timeutil import now_local

ASKS = ("morning", "evening")
MOOD_MIN, MOOD_MAX = 1, 5
MOOD_LABELS = {1: "sin ganas de nada", 2: "flojo", 3: "normal", 4: "con energía", 5: "enérgico"}

# Los que aparecen la primera vez. Si Marcos los borra, no vuelven.
DEFAULTS = [
    {"name": "Dormir más de 8 horas", "color": "purple", "goal": 5, "ask": "morning"},
    {"name": "Hacer deporte", "color": "green", "goal": 3, "ask": "evening"},
    {"name": "Leer", "color": "orange", "goal": 5, "ask": "evening"},
    {"name": "Estudiar", "color": "pink", "goal": 5, "ask": "evening"},
]
SEEDED_KEY = "habits.seeded"


class HabitNotFound(Exception):
    pass


class HabitRuleError(Exception):
    pass


def _notify() -> None:
    bus.publish("habits.changed")


def today() -> date:
    return now_local().date()


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _get(session: Session, habit_id: int) -> Habit:
    habit = session.get(Habit, habit_id)
    if habit is None:
        raise HabitNotFound(f"No existe el hábito {habit_id}")
    return habit


def ensure_defaults(session: Session) -> None:
    """Crea los hábitos iniciales la primera vez (una sola consulta después)."""
    if kv_get(SEEDED_KEY):
        return
    # En su propia sesión: un commit en la de quien llama caducaría lo que
    # ya tenga cargado (p. ej. las tareas del resumen semanal).
    with Session(session.get_bind()) as own:
        if own.exec(select(func.count()).select_from(Habit)).one() == 0:
            for position, habit in enumerate(DEFAULTS):
                own.add(Habit(**habit, position=float(position)))
            own.commit()
    kv_set(SEEDED_KEY, "1")


def list_habits(session: Session) -> list[Habit]:
    ensure_defaults(session)
    return list(session.exec(select(Habit).order_by(col(Habit.position), col(Habit.id))))


def _days_by_habit(session: Session, since: date | None = None) -> dict[int, set[date]]:
    query = select(HabitCheck)
    if since is not None:
        query = query.where(HabitCheck.day >= since)
    days: dict[int, set[date]] = {}
    for check in session.exec(query):
        days.setdefault(check.habit_id, set()).add(check.day)
    return days


def streak(days: set[date], until: date) -> int:
    """Días seguidos cumplidos hasta hoy. Si hoy aún no está marcado, la
    racha sigue viva desde ayer (el día no ha terminado)."""
    day = until if until in days else until - timedelta(days=1)
    count = 0
    while day in days:
        count += 1
        day -= timedelta(days=1)
    return count


# ── Lectura ─────────────────────────────────────────────────────────
def summary(session: Session, week: date | None = None) -> dict:
    """La semana (de lunes a domingo) que contiene `week`: cada hábito con los
    días cumplidos y su racha, y la energía de cada día. Es lo que devuelve
    cada ruta, así la interfaz no repite cuentas."""
    now = today()
    start = monday_of(week or now)
    end = start + timedelta(days=6)
    habits = list_habits(session)
    days = _days_by_habit(session)
    moods = session.exec(select(Mood).where(Mood.day >= start, Mood.day <= end)).all()
    values = [m.value for m in moods]
    return {
        "today": now.isoformat(),
        "week_start": start.isoformat(),
        "habits": [
            {
                "id": h.id,
                "name": h.name,
                "color": h.color,
                "goal": h.goal,
                "ask": h.ask,
                "days": sorted(d.isoformat() for d in days.get(h.id, set()) if start <= d <= end),
                "streak": streak(days.get(h.id, set()), now),
            }
            for h in habits
        ],
        "mood": {m.day.isoformat(): m.value for m in moods},
        "mood_average": round(sum(values) / len(values), 1) if values else None,
    }


def day_status(session: Session, day: date) -> tuple[list[tuple[Habit, bool, int]], int | None]:
    """([(hábito, cumplido ese día, días cumplidos esa semana)], energía del día)
    para los check-ins y el contexto del asistente."""
    start = monday_of(day)
    days = _days_by_habit(session, since=start)
    habits = [
        (h, day in days.get(h.id, set()), sum(1 for d in days.get(h.id, set()) if start <= d <= day))
        for h in list_habits(session)
    ]
    mood = session.get(Mood, day)
    return habits, mood.value if mood else None


def week_report(session: Session, until: date) -> tuple[list[tuple[Habit, int, int]], float | None]:
    """([(hábito, días cumplidos de lunes a `until`, racha)], energía media)
    para el resumen del domingo."""
    start = monday_of(until)
    days = _days_by_habit(session)
    report = [
        (h, sum(1 for d in days.get(h.id, set()) if start <= d <= until), streak(days.get(h.id, set()), until))
        for h in list_habits(session)
    ]
    values = session.exec(select(Mood.value).where(Mood.day >= start, Mood.day <= until)).all()
    return report, (round(sum(values) / len(values), 1) if values else None)


def is_done(session: Session, habit_id: int, day: date) -> bool:
    return session.exec(
        select(HabitCheck).where(HabitCheck.habit_id == habit_id, HabitCheck.day == day)
    ).first() is not None


def mood_of(session: Session, day: date) -> int | None:
    mood = session.get(Mood, day)
    return mood.value if mood else None


def find(session: Session, name: str) -> Habit:
    """Busca un hábito por su nombre sin tildes ni mayúsculas; vale con un
    trozo ("deporte", "dormir")."""
    wanted = _fold(name)
    habits = list_habits(session)
    exact = [h for h in habits if _fold(h.name) == wanted]
    partial = [h for h in habits if wanted and (wanted in _fold(h.name) or _fold(h.name) in wanted)]
    match = exact or partial
    if len(match) != 1:
        names = ", ".join(h.name for h in habits) or "ninguno"
        raise HabitNotFound(f"No sé a qué hábito se refiere «{name}». Los que hay: {names}")
    return match[0]


def _fold(text: str) -> str:
    plain = unicodedata.normalize("NFD", (text or "").strip().lower())
    return "".join(c for c in plain if unicodedata.category(c) != "Mn")


# ── Cambios ─────────────────────────────────────────────────────────
def _check_values(color: str | None = None, goal: int | None = None, ask: str | None = None) -> None:
    if color is not None and color not in TASK_COLORS:
        raise HabitRuleError(f"Color no válido: {color}")
    if goal is not None and not 1 <= goal <= 7:
        raise HabitRuleError("El objetivo va de 1 a 7 días a la semana")
    if ask is not None and ask not in ASKS:
        raise HabitRuleError("Se pregunta por la mañana (morning) o por la noche (evening)")


def create(
    session: Session,
    name: str,
    color: str = "green",
    goal: int = 7,
    ask: str = "evening",
    days: list[date] | None = None,
) -> Habit:
    """`days` = días ya cumplidos: los usa "Deshacer" tras borrar un hábito."""
    _check_values(color, goal, ask)
    ensure_defaults(session)
    last = session.exec(select(func.max(Habit.position))).one()
    habit = Habit(name=name.strip(), color=color, goal=goal, ask=ask, position=(last + 1.0) if last is not None else 0.0)
    session.add(habit)
    session.commit()
    session.refresh(habit)
    for day in set(days or []):
        session.add(HabitCheck(habit_id=habit.id, day=day))
    session.commit()
    _notify()
    return habit


def update(session: Session, habit_id: int, **changes) -> Habit:
    """`changes` solo trae lo que se quiere tocar."""
    _check_values(changes.get("color"), changes.get("goal"), changes.get("ask"))
    habit = _get(session, habit_id)
    for key, value in changes.items():
        setattr(habit, key, value.strip() if isinstance(value, str) else value)
    session.add(habit)
    session.commit()
    _notify()
    return habit


def delete(session: Session, habit_id: int) -> dict:
    """Lo borra con sus días; devuelve lo necesario para volver a crearlo."""
    habit = _get(session, habit_id)
    days = sorted(_days_by_habit(session).get(habit_id, set()))
    deleted = {
        "name": habit.name,
        "color": habit.color,
        "goal": habit.goal,
        "ask": habit.ask,
        "days": [d.isoformat() for d in days],
    }
    for check in session.exec(select(HabitCheck).where(HabitCheck.habit_id == habit_id)):
        session.delete(check)
    session.delete(habit)
    session.commit()
    _notify()
    return deleted


def set_done(session: Session, habit_id: int, day: date, done: bool) -> None:
    if day > today():
        raise HabitRuleError("No se puede marcar un día que aún no ha llegado")
    _get(session, habit_id)
    existing = session.exec(
        select(HabitCheck).where(HabitCheck.habit_id == habit_id, HabitCheck.day == day)
    ).first()
    if done and existing is None:
        session.add(HabitCheck(habit_id=habit_id, day=day))
    elif not done and existing is not None:
        session.delete(existing)
    else:
        return
    try:
        session.commit()
    except IntegrityError:
        # Dos toques a la vez (web y Telegram): el otro ya lo ha marcado.
        session.rollback()
    _notify()


def set_mood(session: Session, day: date, value: int | None) -> None:
    """`value` None borra la energía de ese día."""
    if day > today():
        raise HabitRuleError("No se puede apuntar un día que aún no ha llegado")
    if value is not None and not MOOD_MIN <= value <= MOOD_MAX:
        raise HabitRuleError("La energía va del 1 (sin ganas de nada) al 5 (enérgico)")
    mood = session.get(Mood, day)
    if value is None:
        if mood is None:
            return
        session.delete(mood)
    elif mood is None:
        session.add(Mood(day=day, value=value))
    else:
        mood.value = value
        session.add(mood)
    session.commit()
    _notify()
