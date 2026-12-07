from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlmodel import Session

from app.agent.tools import READ_ONLY_ERROR
from app.config import get_settings
from app.db import get_session
from app.integrations.calendar.base import CalendarError, EventData
from app.schemas import EventCreate, EventOut, EventUpdate
from app.services import campus_service
from app.services.calendar_service import CalendarService, get_calendar_service
from app.timeutil import parse_dt

router = APIRouter(prefix="/api/calendar", tags=["calendar"])


def _out(event_id: str, ev: EventData, source: str) -> EventOut:
    return EventOut(
        id=event_id,
        calendar=ev.calendar,
        title=ev.title,
        start=ev.start,
        end=ev.end,
        all_day=ev.all_day,
        location=ev.location,
        notes=ev.notes,
        recurring=ev.recurring,
        source=source,
    )


def _aware(value: datetime) -> datetime:
    return parse_dt(value.isoformat())


@router.get("/events", response_model=list[EventOut])
def list_events(
    start: datetime = Query(...),
    end: datetime = Query(...),
    session: Session = Depends(get_session),
    cal: CalendarService = Depends(get_calendar_service),
):
    try:
        events = cal.list_events(session, _aware(start), _aware(end))
    except CalendarError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return [_out(i, e, cal.provider.source) for i, e in events]


def writable() -> None:
    """Dependencia de las rutas que modifican eventos."""
    if get_settings().calendar_read_only:
        raise HTTPException(status_code=403, detail=READ_ONLY_ERROR)


@router.post("/events", response_model=EventOut, status_code=201, dependencies=[Depends(writable)])
def create_event(
    body: EventCreate,
    session: Session = Depends(get_session),
    cal: CalendarService = Depends(get_calendar_service),
):
    try:
        event_id, ev = cal.create_event(
            session,
            title=body.title,
            start=_aware(body.start),
            end=_aware(body.end) if body.end else None,
            all_day=body.all_day,
            location=body.location,
            notes=body.notes,
            calendar=body.calendar,
        )
    except CalendarError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _out(event_id, ev, cal.provider.source)


@router.patch("/events/{event_id:path}", response_model=EventOut, dependencies=[Depends(writable)])
def update_event(
    event_id: str,
    body: EventUpdate,
    session: Session = Depends(get_session),
    cal: CalendarService = Depends(get_calendar_service),
):
    changes = body.model_dump(exclude_unset=True)
    for key in ("start", "end"):
        if changes.get(key):
            changes[key] = _aware(changes[key])
    try:
        new_id, ev = cal.update_event(session, event_id, **changes)
    except CalendarError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _out(new_id, ev, cal.provider.source)


@router.delete("/events/{event_id:path}", status_code=204, dependencies=[Depends(writable)])
def delete_event(
    event_id: str,
    session: Session = Depends(get_session),
    cal: CalendarService = Depends(get_calendar_service),
):
    try:
        cal.delete_event(session, event_id)
    except CalendarError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(status_code=204)


@router.post("/sync")
async def sync_now(force: bool = False, cal: CalendarService = Depends(get_calendar_service)):
    """Pone al día la caché de iCloud. La web lo llama al abrirse, después de
    pintar lo que ya tenía; con ``force`` se salta el margen entre sincronizaciones."""
    import asyncio

    # De paso, el Campus Virtual (solo si toca: cada pocas horas). Así llegan
    # sus entregas aunque el cron fallara.
    await asyncio.to_thread(campus_service.refresh)
    try:
        changed = await asyncio.to_thread(cal.refresh, force)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"changed": changed}


@router.post("/campus")
async def sync_campus():
    """Ajustes → "Sincronizar ahora" del Campus Virtual: lo lee ya."""
    import asyncio

    return await asyncio.to_thread(campus_service.refresh, True)
