"""Fechas: todo se guarda en UTC sin tzinfo (SQLite no guarda zonas) y se
convierte a la zona del usuario solo al entrar/salir del sistema."""

from datetime import date, datetime, time, timezone

from app.config import get_settings


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def now_local() -> datetime:
    return datetime.now(get_settings().tz)


def to_utc_naive(value: datetime | date) -> datetime:
    """Acepta datetime con o sin zona (sin zona = hora local del usuario)
    o date (= medianoche local) y devuelve UTC sin tzinfo."""
    tz = get_settings().tz
    if not isinstance(value, datetime):
        value = datetime.combine(value, time.min)
    if value.tzinfo is None:
        value = value.replace(tzinfo=tz)
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def utc_naive_to_local(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc).astimezone(get_settings().tz)


def parse_dt(text: str) -> datetime:
    """ISO 8601 → datetime. Sin offset se interpreta como hora local."""
    dt = datetime.fromisoformat(text.strip().replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=get_settings().tz)
    return dt
