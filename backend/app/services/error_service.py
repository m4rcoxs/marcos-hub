"""Registro de errores (Ajustes → Errores).

Vercel solo guarda sus registros una hora en el plan gratuito: aquí se
guardan los fallos en la base de datos para poder mirarlos (y copiarlos)
días después. Entran por tres sitios:
- todo lo que el código del servidor anota como aviso o error (`log.warning`,
  `log.exception`…): un periódico que no responde, la IA sin cuota, iCloud,
  Telegram… (`ErrorLogHandler`, colgado del logger "app");
- los fallos sin capturar de una petición, los que en la web salen como "el
  servidor no responde" (`main.py`);
- los fallos de la web en un dispositivo (`/api/errors/report`).

Los repetidos se juntan en una fila con su cuenta, y lo que lleva más de 30
días sin repetirse se borra solo. Registrar un error nunca debe romper nada:
si falla, se deja estar.
"""

import hashlib
import logging
import re
import threading
from datetime import timedelta

from sqlmodel import Session, col, delete, select

from app.config import get_settings
from app.db import engine
from app.models import ErrorLog
from app.timeutil import now_utc

KEEP = timedelta(days=30)
MAX_MESSAGE = 500
MAX_DETAIL = 6000

# Logger → nombre que entiende Marcos. El primero que encaje.
AREAS = (
    ("app.services.news_service", "Noticias"),
    ("app.api.news", "Noticias"),
    ("app.agent.llm", "IA"),
    ("app.agent.runner", "Asistente"),
    ("app.services.quick_task", "Añadir tarea"),
    ("app.agent.checkin", "Aviso de la mañana"),
    ("app.api.hooks", "Cron"),
    ("app.integrations.calendar", "Calendario (iCloud)"),
    ("app.services.calendar_service", "Calendario (iCloud)"),
    ("app.services.campus_service", "Campus Virtual"),
    ("app.services.aid_service", "Ayudas"),
    ("app.integrations.telegram", "Telegram"),
    ("app.services.notify_service", "Avisos"),
)
# Ruta de la API → sección, para los fallos sin capturar.
SECTIONS = {
    "tasks": "Tareas",
    "habits": "Hábitos",
    "health": "Pasos (atajo del iPhone)",
    "news": "Noticias",
    "calendar": "Calendario",
    "school": "Escolar",
    "subscriptions": "Suscripciones",
    "notices": "Avisos",
    "projects": "Proyectos",
    "aids": "Ayudas",
    "chat": "Asistente",
    "telegram": "Telegram",
    "cron": "Cron",
    "auth": "Inicio de sesión",
    "preferences": "Ajustes",
    "errors": "Errores",
}
SECRET_FIELDS = (
    "app_password",
    "session_secret",
    "llm_api_key",
    "gemini_api_key",
    "groq_api_key",
    "icloud_app_password",
    "telegram_bot_token",
    "telegram_webhook_secret",
    "cron_secret",
    "health_secret",
    "campus_ical_url",
)

_busy = threading.local()  # para no registrar los fallos de registrar


def area_for_logger(name: str) -> str:
    for prefix, area in AREAS:
        if name.startswith(prefix):
            return area
    return name.removeprefix("app.").split(".")[-1]


def area_for_path(path: str) -> str:
    parts = path.strip("/").split("/")
    key = parts[1] if len(parts) > 1 and parts[0] == "api" else ""
    return SECTIONS.get(key, "Servidor")


def scrub(text: str) -> str:
    """Quita las claves de lo que se guarda (la URL de Telegram lleva el
    token, la de la base de datos su contraseña…)."""
    settings = get_settings()
    for field in SECRET_FIELDS:
        value = (getattr(settings, field, "") or "").strip()
        if len(value) >= 6:
            text = text.replace(value, "•••")
    return re.sub(r"(://[^:/@\s]+:)[^@\s]+@", r"\1•••@", text)


def _fingerprint(origin: str, area: str, message: str) -> str:
    # Sin números: "tardó 8.2 s" y "tardó 9.1 s" son el mismo fallo.
    shape = re.sub(r"\d+", "#", message)[:300]
    return hashlib.sha256(f"{origin}|{area}|{shape}".encode()).hexdigest()


def record(origin: str, area: str, level: str, message: str, detail: str = "") -> None:
    if getattr(_busy, "on", False):
        return
    _busy.on = True
    try:
        message = scrub(message.strip() or "(sin mensaje)")[:MAX_MESSAGE]
        detail = scrub(detail.strip())[-MAX_DETAIL:]
        fingerprint = _fingerprint(origin, area, message)
        now = now_utc()
        with Session(engine) as session:
            row = session.exec(select(ErrorLog).where(ErrorLog.fingerprint == fingerprint)).first()
            if row:
                row.count += 1
                row.last_seen = now
                row.resolved = False  # ha vuelto a pasar
                row.message, row.detail = message, detail or row.detail
            else:
                session.execute(delete(ErrorLog).where(col(ErrorLog.last_seen) < now - KEEP))
                row = ErrorLog(fingerprint=fingerprint, origin=origin, area=area, level=level,
                               message=message, detail=detail, first_seen=now, last_seen=now)
            session.add(row)
            session.commit()
    except Exception:  # noqa: BLE001  (sin base de datos no hay dónde apuntarlo)
        pass
    finally:
        _busy.on = False


class ErrorLogHandler(logging.Handler):
    """Guarda los avisos y errores que anota el código del HUB."""

    def __init__(self) -> None:
        super().__init__(level=logging.WARNING)

    def emit(self, record_: logging.LogRecord) -> None:
        try:
            message = record_.getMessage()
            detail = ""
            if record_.exc_info:
                detail = logging.Formatter().formatException(record_.exc_info)
        except Exception:  # noqa: BLE001
            return
        level = "error" if record_.levelno >= logging.ERROR else "aviso"
        record("servidor", area_for_logger(record_.name), level, message, detail)


# ── Para la pantalla de Ajustes ─────────────────────────────────────
def open_errors(session: Session) -> list[ErrorLog]:
    return list(
        session.exec(
            select(ErrorLog).where(col(ErrorLog.resolved).is_(False)).order_by(col(ErrorLog.last_seen).desc()).limit(100)
        )
    )


def set_resolved(session: Session, error_id: int, resolved: bool) -> bool:
    row = session.get(ErrorLog, error_id)
    if row is None:
        return False
    row.resolved = resolved
    session.add(row)
    session.commit()
    return True
