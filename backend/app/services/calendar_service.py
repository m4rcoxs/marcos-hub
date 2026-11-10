"""Calendario: la UI y la IA leen siempre de la caché local (instantáneo) y
escriben a través del proveedor (iCloud o local), actualizando la caché en
el acto para que el cambio se vea sin esperar a la siguiente sincronización.
"""

import asyncio
import hashlib
import logging
from datetime import datetime, timedelta

from sqlalchemy import delete
from sqlmodel import Session, col, select

from app.config import get_settings
from app.db import engine
from app.event_bus import bus
from app.integrations.calendar.base import CalendarError, CalendarProvider, EventData
from app.integrations.calendar.local import LocalProvider
from app.kv import kv_get, kv_set
from app.models import CalendarEvent
from app.timeutil import now_local, to_utc_naive, utc_naive_to_local

log = logging.getLogger(__name__)

# Hacia atrás, lo bastante para la vista de mes entera (empieza el lunes de
# la semana del día 1, hasta ~37 días antes de hoy): con 14 días, casi todo
# el mes se pedía a iCloud en directo en cada carga en vez de a la caché.
SYNC_PAST = timedelta(days=45)
SYNC_FUTURE = timedelta(days=90)
DEFAULT_DURATION = timedelta(hours=1)
LAST_SYNC_KEY = "calendar.last_sync"
SIGNATURE_KEY = "calendar.signature"


def _signature(events: list[EventData]) -> str:
    """Huella de lo descargado, igual en cualquier proceso (el `hash()` de
    Python cambia en cada arranque)."""
    rows = sorted(
        (e.uid, e.start.isoformat(), e.end.isoformat(), e.title, e.all_day, e.calendar, e.location or "", e.notes or "")
        for e in events
    )
    return hashlib.sha256(repr(rows).encode()).hexdigest()


def _row_id(uid: str, start: datetime) -> str:
    return f"{uid}|{to_utc_naive(start).isoformat()}"


def _to_row(ev: EventData, source: str) -> CalendarEvent:
    return CalendarEvent(
        id=_row_id(ev.uid, ev.start),
        uid=ev.uid,
        source=source,
        calendar=ev.calendar,
        title=ev.title,
        start=to_utc_naive(ev.start),
        end=to_utc_naive(ev.end),
        all_day=ev.all_day,
        location=ev.location,
        notes=ev.notes,
        href=ev.href,
        recurring=ev.recurring,
    )


def _to_event(row: CalendarEvent) -> EventData:
    return EventData(
        uid=row.uid,
        calendar=row.calendar,
        title=row.title,
        start=utc_naive_to_local(row.start),
        end=utc_naive_to_local(row.end),
        all_day=row.all_day,
        location=row.location,
        notes=row.notes,
        href=row.href,
        recurring=row.recurring,
    )


class CalendarService:
    def __init__(self, provider: CalendarProvider) -> None:
        self.provider = provider
        self._last_signature: str | None = None
        self.last_sync: datetime | None = None
        self.last_error: str | None = None

    # ── Lectura ────────────────────────────────────────────────────
    def _sync_window(self) -> tuple[datetime, datetime]:
        today = now_local().replace(hour=0, minute=0, second=0, microsecond=0)
        return today - SYNC_PAST, today + SYNC_FUTURE

    def list_events(
        self, session: Session, start: datetime, end: datetime
    ) -> list[tuple[str, EventData]]:
        """Devuelve [(id, evento)] que solapan [start, end). Lee de la caché,
        sin esperar a iCloud: ponerla al día es cosa de ``refresh``."""
        win_start, win_end = self._sync_window()
        if self.provider.remote and (start < win_start or end > win_end):
            # Fuera de la ventana sincronizada: se consulta en directo.
            return [
                (_row_id(ev.uid, ev.start), ev)
                for ev in sorted(self.provider.fetch(start, end), key=lambda e: e.start)
            ]
        rows = session.exec(
            select(CalendarEvent)
            .where(CalendarEvent.start < to_utc_naive(end))
            .where(CalendarEvent.end > to_utc_naive(start))
            .order_by(col(CalendarEvent.start))
        )
        return [(row.id, _to_event(row)) for row in rows]

    def _get_row(self, session: Session, event_id: str) -> CalendarEvent:
        row = session.get(CalendarEvent, event_id)
        if row is None:
            raise CalendarError(f"No existe el evento {event_id}")
        return row

    # ── Escritura ──────────────────────────────────────────────────
    def create_event(
        self,
        session: Session,
        title: str,
        start: datetime,
        end: datetime | None = None,
        all_day: bool = False,
        location: str | None = None,
        notes: str | None = None,
        calendar: str | None = None,
    ) -> tuple[str, EventData]:
        tz = get_settings().tz
        start = start.astimezone(tz)
        if all_day:
            start = start.replace(hour=0, minute=0, second=0, microsecond=0)
            end = (
                end.astimezone(tz).replace(hour=0, minute=0, second=0, microsecond=0)
                if end
                else start
            )
            if end <= start:
                end = start + timedelta(days=1)
        else:
            end = end.astimezone(tz) if end else start + DEFAULT_DURATION
            if end <= start:
                raise CalendarError("La hora de fin debe ser posterior a la de inicio")

        draft = EventData(
            uid="",
            calendar=calendar or "",
            title=title.strip(),
            start=start,
            end=end,
            all_day=all_day,
            location=location,
            notes=notes,
        )
        created = self.provider.create(draft)
        row = _to_row(created, self.provider.source)
        session.merge(row)
        session.commit()
        bus.publish("calendar.changed")
        return row.id, created

    def update_event(self, session: Session, event_id: str, **changes) -> tuple[str, EventData]:
        row = self._get_row(session, event_id)
        tz = get_settings().tz
        for key in ("start", "end"):
            if changes.get(key) is not None:
                changes[key] = changes[key].astimezone(tz)
        existing = _to_event(row)
        # Si se mueve el inicio sin decir el fin, se conserva la duración.
        if changes.get("start") is not None and changes.get("end") is None:
            changes["end"] = changes["start"] + (existing.end - existing.start)
        updated = self.provider.update(existing, changes)
        new_row = _to_row(updated, row.source)
        if new_row.id == row.id:
            for field, value in new_row.model_dump().items():
                setattr(row, field, value)
            session.add(row)
        else:  # el id incluye el inicio: si cambia, es otra fila
            session.delete(row)
            session.flush()
            session.add(new_row)
        session.commit()
        bus.publish("calendar.changed")
        return new_row.id, updated

    def delete_event(self, session: Session, event_id: str) -> EventData:
        row = self._get_row(session, event_id)
        existing = _to_event(row)
        self.provider.delete(existing)
        session.delete(row)
        session.commit()
        bus.publish("calendar.changed")
        return existing

    # ── Sincronización (solo proveedores remotos) ──────────────────
    def sync_now(self) -> bool:
        """Descarga la ventana de eventos; si algo cambió, reemplaza la caché
        y avisa al frontend. Devuelve True si hubo cambios."""
        if not self.provider.remote:
            return False
        win_start, win_end = self._sync_window()
        events = self.provider.fetch(win_start, win_end)
        signature = _signature(events)
        self.last_sync = now_local()
        self.last_error = None
        # La huella se guarda en la base de datos: en serverless cada instancia
        # nueva volvía a escribir todos los eventos aunque no hubiera cambiado nada.
        if signature == (self._last_signature or kv_get(SIGNATURE_KEY)):
            self._last_signature = signature
            return False

        # La caché es justo lo descargado: se sustituye entera, de una vez
        # (también se van los eventos que ya quedaron fuera de la ventana).
        rows = {row.id: row for row in (_to_row(ev, self.provider.source) for ev in events)}
        with Session(engine) as session:
            session.execute(delete(CalendarEvent).where(col(CalendarEvent.source) == self.provider.source))
            session.add_all(rows.values())
            session.commit()
        kv_set(SIGNATURE_KEY, signature)
        self._last_signature = signature
        bus.publish("calendar.changed")
        log.info("Calendario sincronizado: %d eventos", len(events))
        return True

    def refresh(self, force: bool = False) -> bool:
        """Pone la caché al día con iCloud y dice si algo cambió.

        En serverless no hay bucle de sincronización: lo llaman la web al
        abrirse (después de pintar lo que ya hay en caché, para no hacer
        esperar) y el cron. Sin ``force`` no repite una sincronización hecha
        hace menos de ICLOUD_POLL_SECONDS."""
        settings = get_settings()
        if not self.provider.remote:
            return False
        now = now_local()
        if settings.serverless:
            last = kv_get(LAST_SYNC_KEY)
            if last:
                self.last_sync = datetime.fromisoformat(last)
                recent = now - self.last_sync < timedelta(seconds=settings.icloud_poll_seconds)
                if recent and not force:
                    return False
            # Se anota antes de sincronizar para que varias llamadas simultáneas
            # no lancen cada una su propia descarga.
            kv_set(LAST_SYNC_KEY, now.isoformat())
        try:
            return self.sync_now()
        except Exception as exc:  # noqa: BLE001 - si iCloud falla se sirve la caché
            self.last_error = str(exc)
            log.exception("Fallo sincronizando el calendario")
            if force:
                raise
            return False

    async def run_sync_loop(self) -> None:
        interval = max(15, get_settings().icloud_poll_seconds)
        while True:
            try:
                await asyncio.to_thread(self.sync_now)
            except Exception as exc:  # noqa: BLE001 - la sync nunca debe morir
                self.last_error = str(exc)
                log.exception("Fallo sincronizando el calendario")
            await asyncio.sleep(interval)


def build_calendar_service() -> CalendarService:
    settings = get_settings()
    if settings.icloud_enabled:
        from app.integrations.calendar.icloud import ICloudProvider

        return CalendarService(ICloudProvider(settings))
    log.info("Sin credenciales de iCloud: usando calendario local")
    return CalendarService(LocalProvider())


calendar_service: CalendarService | None = None


def get_calendar_service() -> CalendarService:
    global calendar_service
    if calendar_service is None:
        calendar_service = build_calendar_service()
    return calendar_service
