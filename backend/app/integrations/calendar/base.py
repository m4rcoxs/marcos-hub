"""Contrato común para cualquier origen de calendario.

Si Apple cambia algo, o algún día quieres añadir Google Calendar, solo se
toca una implementación de esta interfaz; el resto de la app no se entera.
"""

from dataclasses import dataclass, replace
from datetime import datetime
from typing import Protocol


class CalendarError(Exception):
    """Error mostrable al usuario (y a la IA) tal cual."""


@dataclass(frozen=True)
class EventData:
    uid: str
    calendar: str
    title: str
    start: datetime  # siempre con zona horaria
    end: datetime  # siempre con zona horaria
    all_day: bool = False
    location: str | None = None
    notes: str | None = None
    href: str | None = None
    recurring: bool = False

    def with_changes(self, **changes) -> "EventData":
        return replace(self, **{k: v for k, v in changes.items() if v is not None})


class CalendarProvider(Protocol):
    source: str  # "local" | "icloud"
    remote: bool  # True si hay que sincronizar desde fuera

    def calendar_names(self) -> list[str]: ...

    def fetch(self, start: datetime, end: datetime) -> list[EventData]: ...

    def create(self, draft: EventData) -> EventData: ...

    def update(self, existing: EventData, changes: dict) -> EventData: ...

    def delete(self, existing: EventData) -> None: ...
