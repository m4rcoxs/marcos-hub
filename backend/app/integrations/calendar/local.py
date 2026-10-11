"""Calendario local (SQLite). Se usa cuando no hay credenciales de iCloud,
para poder desarrollar la UI y el agente sin depender de Apple."""

import uuid
from datetime import datetime

from app.integrations.calendar.base import EventData


class LocalProvider:
    source = "local"
    remote = False

    def calendar_names(self) -> list[str]:
        return ["Local"]

    def fetch(self, start: datetime, end: datetime) -> list[EventData]:
        # Los eventos locales viven directamente en la tabla CalendarEvent.
        return []

    def create(self, draft: EventData) -> EventData:
        return draft.with_changes(uid=f"{uuid.uuid4()}@marcos-hub", calendar="Local")

    def update(self, existing: EventData, changes: dict) -> EventData:
        return existing.with_changes(**changes)

    def delete(self, existing: EventData) -> None:
        return None
