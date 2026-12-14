"""«Añadir tarea» escrito como se habla (lo pidió Marcos el 14 de diciembre
de 2026: apunta todo a mano y quería que la IA trabajara dentro de la app).
"entregar práctica de Redes el lunes a las 23:59" → entrega del lunes,
hasta las 23:59; "repasar tema 3 el jueves" → tarea para el jueves. La web
solo lo manda aquí si el texto parece llevar una fecha o una hora; sin IA, o
si falla, se apunta tal cual, como siempre."""

import json
import logging
import re
from datetime import date

from app.agent.llm import LLMClient

log = logging.getLogger(__name__)

WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]

PROMPT = (
    "Hoy es {weekday} {today}. Marcos ha escrito esto en «Añadir tarea» de su app: «{text}».\n"
    "Contesta SOLO con un JSON así: "
    '{{"title": "...", "due_date": "AAAA-MM-DD" o null, "due_time": "HH:MM" o null, '
    '"planned_date": "AAAA-MM-DD" o null}}\n'
    "- title: lo que hay que hacer, con sus palabras, sin la fecha ni la hora, con mayúscula inicial.\n"
    "- due_date: solo si es algo que se entrega o vence ese día (entrega, entregar, examen, "
    "cuestionario, plazo, vence, «hasta el…»). due_time, la hora límite si la dice.\n"
    "- planned_date: si es algo que piensa HACER ese día (estudiar, repasar, llamar, comprar…).\n"
    "- Sin fecha, los dos null. «mañana» es el día siguiente; un día de la semana es el "
    "próximo que llega (si es hoy, hoy); «el 20» es el próximo día 20."
)


def _day(raw: object, today: date) -> date | None:
    try:
        day = date.fromisoformat(str(raw))
    except ValueError:
        return None
    return day if day >= today else None  # una fecha pasada es un malentendido


def clean(reply: str, text: str, today: date) -> dict:
    """Lo que vale de la respuesta de la IA. Nada se inventa: lo que no se
    entiende se queda fuera y, como mucho, se apunta el texto tal cual."""
    match = re.search(r"\{.*\}", reply or "", re.S)
    try:
        data = json.loads(match.group(0)) if match else {}
    except json.JSONDecodeError:
        data = {}
    if not isinstance(data, dict):
        data = {}
    title = str(data.get("title") or "").strip()[:200] or text
    due = _day(data.get("due_date"), today)
    time = str(data.get("due_time") or "")
    planned = _day(data.get("planned_date"), today)
    return {
        "title": title,
        "due_date": due,
        "due_time": time if due and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", time) else None,
        # Las entregas no llevan día de hacerla, y nunca después de la entrega.
        "planned_date": planned if not due else None,
    }


async def understand(llm: LLMClient | None, text: str, today: date) -> dict:
    if llm is None:
        return clean("", text, today)
    prompt = PROMPT.format(weekday=WEEKDAYS[today.weekday()], today=today.isoformat(), text=text)
    try:
        reply = await llm.complete([{"role": "user", "content": prompt}], [])
    except Exception as exc:  # noqa: BLE001  (sin IA se apunta tal cual)
        log.warning("Añadir tarea: la IA no ha podido leer la fecha: %s", exc)
        return clean("", text, today)
    return clean(reply.get("content") or "", text, today)
