"""Cuántas consultas gratis de Gemini se han gastado hoy.

Google no dice cuántas quedan: se cuentan aquí, cada petición que sale hacia
Gemini (también los reintentos y las veces que el chat tira de él porque Groq
ha fallado). Se guarda en `kv` porque en serverless no hay memoria entre
peticiones. El "día" es el de Google: empieza a medianoche de California,
que en España son las 9:00 (todo el año: los dos cambian de hora).
"""

import json
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.config import get_settings
from app.kv import kv_get, kv_set

KEY = "gemini.usage"
GOOGLE_TZ = ZoneInfo("America/Los_Angeles")


def _day(now: datetime) -> str:
    return now.astimezone(GOOGLE_TZ).date().isoformat()


def next_reset(now: datetime) -> datetime:
    """Cuándo vuelve a empezar el cupo (en la zona de `now`)."""
    google_now = now.astimezone(GOOGLE_TZ)
    tomorrow = datetime.combine(google_now.date() + timedelta(days=1), time.min, GOOGLE_TZ)
    return tomorrow.astimezone(now.tzinfo)


def limit() -> int:
    return get_settings().gemini_daily_limit


def used(now: datetime) -> int:
    try:
        stored = json.loads(kv_get(KEY) or "{}")
    except ValueError:
        return 0
    return int(stored.get("used", 0)) if stored.get("day") == _day(now) else 0


def _save(now: datetime, value: int) -> None:
    kv_set(KEY, json.dumps({"day": _day(now), "used": value}))


def count(now: datetime) -> None:
    """Una petición más a Gemini."""
    _save(now, used(now) + 1)


def exhausted(now: datetime) -> None:
    """Google ha dicho que se acabó el cupo del día: el contador se pone al
    máximo aunque las cuentas de aquí dijeran otra cosa."""
    _save(now, max(used(now), limit()))
