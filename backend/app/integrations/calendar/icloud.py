"""iCloud Calendar vía CalDAV.

Apple no ofrece API REST ni webhooks: se lee por polling (ver
``calendar_service.run_sync_loop``) y se escribe subiendo ficheros .ics.
La autenticación es con una contraseña de aplicación del Apple ID.

La librería ``caldav`` es síncrona; todas las llamadas se hacen desde un
hilo (``asyncio.to_thread``) y se serializan con un lock.
"""

import logging
import threading
import uuid
from datetime import date, datetime, time, timedelta, timezone

import caldav
import icalendar
from caldav.lib.error import DAVError

from app.config import Settings
from app.integrations.calendar.base import CalendarError, EventData

log = logging.getLogger(__name__)

ICLOUD_CALDAV_URL = "https://caldav.icloud.com/"
_FIELD_MAP = {"title": "summary", "location": "location", "notes": "description"}


class ICloudProvider:
    source = "icloud"
    remote = True

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._tz = settings.tz
        self._client = caldav.DAVClient(
            url=ICLOUD_CALDAV_URL,
            username=settings.icloud_user,
            password=settings.icloud_app_password,
        )
        self._calendars: list | None = None
        self._lock = threading.RLock()

    # ── Calendarios ────────────────────────────────────────────────
    def _all_calendars(self) -> list:
        if self._calendars is None:
            try:
                calendars = self._client.principal().calendars()
            except DAVError as exc:
                raise CalendarError(f"No se pudo conectar con iCloud: {exc}") from exc
            wanted = self._settings.icloud_calendar_names
            if wanted:
                calendars = [c for c in calendars if c.name in wanted]
            if not calendars:
                raise CalendarError("No se encontró ningún calendario en iCloud")
            self._calendars = calendars
        return self._calendars

    def _calendar(self, name: str | None = None):
        name = name or self._settings.icloud_default_calendar
        calendars = self._all_calendars()
        for cal in calendars:
            if cal.name == name:
                return cal
        return calendars[0]

    def calendar_names(self) -> list[str]:
        with self._lock:
            return [c.name for c in self._all_calendars()]

    # ── Lectura ────────────────────────────────────────────────────
    def fetch(self, start: datetime, end: datetime) -> list[EventData]:
        with self._lock:
            events: list[EventData] = []
            for cal in self._all_calendars():
                try:
                    results = cal.search(start=start, end=end, event=True, expand=True)
                except DAVError as exc:
                    log.warning("Error leyendo %s: %s", cal.name, exc)
                    continue
                for obj in results:
                    for comp in obj.icalendar_instance.walk("VEVENT"):
                        try:
                            events.append(self._to_event(comp, cal.name, str(obj.url)))
                        except Exception:  # un evento raro no tumba la sync
                            log.exception("VEVENT ignorado en %s", cal.name)
            return events

    def _to_event(self, comp, calendar_name: str, href: str) -> EventData:
        dtstart = comp.decoded("DTSTART")
        all_day = not isinstance(dtstart, datetime)
        if "DTEND" in comp:
            dtend = comp.decoded("DTEND")
        elif "DURATION" in comp:
            dtend = dtstart + comp.decoded("DURATION")
        else:
            dtend = dtstart + (timedelta(days=1) if all_day else timedelta(hours=1))

        return EventData(
            uid=str(comp.get("UID", uuid.uuid4())),
            calendar=calendar_name,
            title=str(comp.get("SUMMARY", "(Sin título)")),
            start=self._aware(dtstart),
            end=self._aware(dtend),
            all_day=all_day,
            location=str(comp["LOCATION"]) if comp.get("LOCATION") else None,
            notes=str(comp["DESCRIPTION"]) if comp.get("DESCRIPTION") else None,
            href=href,
            recurring="RRULE" in comp or "RECURRENCE-ID" in comp,
        )

    def _aware(self, value: date | datetime) -> datetime:
        if not isinstance(value, datetime):
            return datetime.combine(value, time.min, tzinfo=self._tz)
        if value.tzinfo is None:  # hora "flotante"
            return value.replace(tzinfo=self._tz)
        return value.astimezone(self._tz)

    # ── Escritura ──────────────────────────────────────────────────
    def create(self, draft: EventData) -> EventData:
        uid = f"{uuid.uuid4()}@marcos-hub"
        vcal = icalendar.Calendar()
        vcal.add("prodid", "-//Marcos HUB//ES")
        vcal.add("version", "2.0")
        vevent = icalendar.Event()
        vevent.add("uid", uid)
        vevent.add("dtstamp", datetime.now(timezone.utc))
        self._set_times(vevent, draft.start, draft.end, draft.all_day)
        vevent.add("summary", draft.title)
        if draft.location:
            vevent.add("location", draft.location)
        if draft.notes:
            vevent.add("description", draft.notes)
        vcal.add_component(vevent)

        with self._lock:
            cal = self._calendar(draft.calendar or None)
            try:
                obj = cal.save_event(vcal.to_ical().decode())
            except DAVError as exc:
                raise CalendarError(f"iCloud rechazó el evento: {exc}") from exc
        return draft.with_changes(uid=uid, calendar=cal.name, href=str(obj.url))

    def update(self, existing: EventData, changes: dict) -> EventData:
        self._ensure_editable(existing)
        updated = existing.with_changes(**changes)
        with self._lock:
            obj = self._load(existing)
            comp = obj.icalendar_component
            for field, ical_key in _FIELD_MAP.items():
                if changes.get(field) is not None:
                    comp.pop(ical_key, None)
                    comp.add(ical_key, changes[field])
            if changes.get("start") is not None or changes.get("end") is not None:
                self._set_times(comp, updated.start, updated.end, updated.all_day)
            try:
                obj.save()
            except DAVError as exc:
                raise CalendarError(f"iCloud rechazó el cambio: {exc}") from exc
        return updated

    def delete(self, existing: EventData) -> None:
        self._ensure_editable(existing)
        with self._lock:
            try:
                self._load(existing).delete()
            except DAVError as exc:
                raise CalendarError(f"No se pudo borrar en iCloud: {exc}") from exc

    # ── Utilidades ─────────────────────────────────────────────────
    def _load(self, existing: EventData):
        if not existing.href:
            raise CalendarError("El evento no tiene referencia en iCloud")
        cal = self._calendar(existing.calendar)
        try:
            obj = cal.event_by_url(existing.href)
            obj.load()
        except DAVError as exc:
            raise CalendarError(f"No se encontró el evento en iCloud: {exc}") from exc
        return obj

    @staticmethod
    def _ensure_editable(event: EventData) -> None:
        if event.recurring:
            raise CalendarError(
                "Es un evento recurrente: de momento modifícalo desde la app Calendario."
            )

    @staticmethod
    def _set_times(comp, start: datetime, end: datetime, all_day: bool) -> None:
        for key in ("dtstart", "dtend", "duration"):
            comp.pop(key, None)
        if all_day:
            comp.add("dtstart", start.date())
            comp.add("dtend", max(end.date(), start.date() + timedelta(days=1)))
        else:
            # En UTC ("Z") para no tener que enviar componentes VTIMEZONE.
            comp.add("dtstart", start.astimezone(timezone.utc))
            comp.add("dtend", end.astimezone(timezone.utc))
