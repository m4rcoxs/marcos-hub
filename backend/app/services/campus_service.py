"""Entregas del Campus Virtual de la UMA (un Moodle). Marcos copia de allí
el enlace de "Exportar calendario" (lleva una clave suya: va en
CAMPUS_ICAL_URL, nunca en el código) y el cron lo lee cada pocas horas.

De todos los eventos solo se quedan las fechas límite (tareas que vencen,
cuestionarios que se cierran…) y cada una entra como una ENTREGA normal del
HUB: sale en el calendario, en "Próximos" y en el plan de la mañana, y se
completa igual que las demás. Lo que Marcos completa, cambia o borra no se
pisa: cada evento del campus se recuerda (`campus.seen`) y solo se vuelve a
tocar si su fecha cambia en el campus."""

import json
import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

import httpx
import icalendar
from sqlmodel import Session

from app.config import get_settings
from app.db import engine
from app.kv import kv_get, kv_set
from app.models import Task
from app.services import task_service
from app.timeutil import now_utc

log = logging.getLogger(__name__)

STATE_KEY = "campus.state"  # última lectura, su error y cuántas entregas trajo
SEEN_KEY = "campus.seen"  # uid del campus → {"task": id o None, "due": fecha}
EVERY = timedelta(hours=3)  # el campus no cambia tanto: no hace falta cada 10 min
FORGET_AFTER = timedelta(days=60)  # pasado esto, una entrega vieja se olvida

# Moodle no dice de qué tipo es cada evento: se sabe por el título, que
# termina (o empieza) con lo que pasa ese día. En español y en inglés, por
# si el campus está en inglés.
_DUE_SUFFIX = re.compile(
    r"\s*[-–:]?\s*\(?\b(vence|vencimiento|se cierra|cierra|cierre|fecha l[ií]mite|"
    r"finaliza|termina|is due|due|closes|close|deadline)\)?\.?$",
    re.IGNORECASE,
)
_DUE_PREFIX = re.compile(
    r"^(vencimiento( de)?|fecha l[ií]mite( de| para)?|cierre( de)?|entrega( de)?|"
    r"fin de (la )?entrega( de)?)\s*[:\-–]?\s+",
    re.IGNORECASE,
)
_QUOTES = "\"'«»“”‘’ "


@dataclass
class CampusEvent:
    uid: str
    title: str
    due: date
    notes: str
    time: str | None = None  # "23:59"; None si el evento es de todo el día


def deadline_title(summary: str) -> str | None:
    """El nombre de la entrega si el evento es una fecha límite; None si no
    (lo que se abre o empieza, las clases, los avisos del profesor…)."""
    summary = " ".join(summary.split())
    if not summary:
        return None
    match = _DUE_SUFFIX.search(summary)
    if match:
        title = summary[: match.start()]
    elif match := _DUE_PREFIX.match(summary):
        title = summary[match.end() :]
    else:
        return None
    title = title.strip(_QUOTES + ".:-–")
    return title or None


def _courses(component) -> list[str]:
    cats = component.get("categories")
    if cats is None:
        return []
    names: list[str] = []
    for item in cats if isinstance(cats, list) else [cats]:
        names += [str(c).strip() for c in getattr(item, "cats", [item]) if str(c).strip()]
    return names


def parse(ics: bytes) -> list[CampusEvent]:
    """Las fechas límite del calendario exportado del campus."""
    tz = get_settings().tz
    events: list[CampusEvent] = []
    for component in icalendar.Calendar.from_ical(ics).walk("VEVENT"):
        title = deadline_title(str(component.get("summary", "")))
        start = component.get("dtstart")
        uid = str(component.get("uid", "")).strip()
        if not title or start is None or not uid:
            continue
        value = start.dt
        if isinstance(value, datetime):
            local = value.astimezone(tz) if value.tzinfo else value.replace(tzinfo=tz)
            # Algo que vence a las 00:00 se entrega, en realidad, la noche antes.
            due = (local - timedelta(minutes=1)).date()
            hour = "23:59" if local.hour == 0 and local.minute == 0 else local.strftime("%H:%M")
        else:
            due, hour = value, None
        course = ", ".join(_courses(component))
        notes = " · ".join(part for part in ("Campus Virtual", course) if part)
        events.append(CampusEvent(uid=uid, title=title, due=due, notes=notes, time=hour))
    return events


def sync(session: Session, events: list[CampusEvent], today: date) -> tuple[int, int]:
    """Crea las entregas nuevas y mueve las que el campus ha cambiado de
    fecha. Devuelve (creadas, movidas)."""
    seen: dict[str, dict] = json.loads(kv_get(SEEN_KEY) or "{}")
    created = moved = 0
    for event in events:
        due = event.due.isoformat()
        entry = seen.get(event.uid)
        if entry is not None and entry.get("task") and entry.get("time") != event.time:
            # La hora (las creadas antes de que se guardara, o si el profesor la cambia).
            task = session.get(Task, entry["task"])
            if task is not None and not task.archived:
                # Las antiguas llevaban la hora en las notas: ya no hace falta.
                notes = re.sub(r" · Hasta las \d\d:\d\d$", "", task.notes or "")
                task_service.update_task(session, task.id, due_time=event.time, notes=notes)
            entry["time"] = event.time
        if entry is None:
            if event.due < today:
                # Ya pasada (la primera vez trae lo de los últimos días): no se crea.
                seen[event.uid] = {"task": None, "due": due}
                continue
            task = task_service.create_task(
                session, event.title, notes=event.notes, due_date=event.due, due_time=event.time
            )
            seen[event.uid] = {"task": task.id, "due": due, "time": event.time}
            created += 1
            continue
        if entry.get("due") != due:
            # La fecha ha cambiado en el campus: se mueve la entrega, si sigue
            # ahí y sin completar. Si Marcos la movió a mano, eso no cuenta
            # como cambio del campus y se respeta.
            task = session.get(Task, entry["task"]) if entry.get("task") else None
            if task is not None and not task.archived and task.due_date != event.due:
                task_service.update_task(session, task.id, due_date=event.due)
                moved += 1
            entry["due"] = due
    oldest = (today - FORGET_AFTER).isoformat()
    seen = {uid: entry for uid, entry in seen.items() if entry.get("due", "") >= oldest}
    kv_set(SEEN_KEY, json.dumps(seen))
    return created, moved


def fetch(url: str) -> bytes:
    response = httpx.get(url, timeout=20, follow_redirects=True)
    response.raise_for_status()
    if b"BEGIN:VCALENDAR" not in response.content[:200]:
        raise ValueError("El enlace no devuelve un calendario: ¿ha caducado o está mal copiado?")
    return response.content


def _friendly(exc: Exception) -> str:
    """El error sin el enlace (lleva la clave de Marcos)."""
    if isinstance(exc, httpx.HTTPStatusError):
        return f"El campus respondió con un error ({exc.response.status_code})"
    if isinstance(exc, httpx.HTTPError):
        return "No se pudo conectar con el campus"
    if isinstance(exc, ValueError):
        return str(exc)
    return "No se pudo leer el calendario del campus"


def status() -> dict:
    state = json.loads(kv_get(STATE_KEY) or "{}")
    return {
        "campus": bool(get_settings().campus_ical_url.strip()),
        "campus_last_sync": state.get("last_sync"),
        "campus_error": state.get("error"),
    }


def refresh(force: bool = False) -> dict:
    """Lee el campus si toca (cada EVERY; `force`, ya). Nunca lanza: un
    fallo se apunta en el estado y en Ajustes → Errores."""
    url = get_settings().campus_ical_url.strip()
    if not url:
        return status()
    state = json.loads(kv_get(STATE_KEY) or "{}")
    now = now_utc()
    last_try = state.get("last_try")
    if not force and last_try and now - datetime.fromisoformat(last_try) < EVERY:
        return status()
    state["last_try"] = now.isoformat()
    try:
        events = parse(fetch(url))
        with Session(engine) as session:
            created, moved = sync(session, events, datetime.now(get_settings().tz).date())
        state.update(last_sync=now.isoformat() + "+00:00", error=None)  # con zona, para la web
        if created or moved:
            log.info("Campus Virtual: %d entregas nuevas, %d movidas", created, moved)
    except Exception as exc:  # noqa: BLE001
        state["error"] = _friendly(exc)
        log.warning("Campus Virtual: %s", state["error"])
    kv_set(STATE_KEY, json.dumps(state))
    return status()
