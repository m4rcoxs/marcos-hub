"""El panel de avisos de la web y los dispositivos que reciben notificaciones."""

from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.db import get_session
from app.services import notify_service

router = APIRouter(tags=["notices"])


class NoticeOut(BaseModel):
    id: int
    kind: str
    title: str
    body: str
    day: str
    read: bool
    created_at: str


class NoticesOut(BaseModel):
    items: list[NoticeOut]
    unread: int


class NoticeIn(BaseModel):
    """Un aviso quitado que vuelve con "Deshacer"."""

    kind: str = Field(min_length=1, max_length=20)
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(max_length=20000)
    day: date
    read: bool = True
    created_at: datetime


class Keys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=200)
    auth: str = Field(min_length=1, max_length=100)


class SubscriptionIn(BaseModel):
    """Lo que da el navegador al activar los avisos (PushSubscription.toJSON())."""

    endpoint: str = Field(min_length=1, max_length=1000, pattern=r"^https://")
    keys: Keys


class EndpointIn(BaseModel):
    endpoint: str = Field(min_length=1, max_length=1000)


@router.get("/api/notices", response_model=NoticesOut)
def list_notices(session: Session = Depends(get_session)):
    return notify_service.summary(session)


@router.post("/api/notices/read", response_model=NoticesOut)
def read_notices(session: Session = Depends(get_session)):
    notify_service.mark_all_read(session)
    return notify_service.summary(session)


@router.delete("/api/notices/{notice_id}", response_model=NoticesOut)
def remove_notice(notice_id: int, session: Session = Depends(get_session)):
    """El ✓ de cada aviso: lo quita del panel."""
    if not notify_service.remove(session, notice_id):
        raise HTTPException(404, "Ese aviso ya no está")
    return notify_service.summary(session)


@router.post("/api/notices/restore", response_model=NoticesOut, status_code=201)
def restore_notice(body: NoticeIn, session: Session = Depends(get_session)):
    notify_service.restore(session, **body.model_dump())
    return notify_service.summary(session)


@router.get("/api/push/key")
def push_key():
    """La clave pública con la que el navegador se apunta a los avisos."""
    return {"key": notify_service.public_key()}


@router.post("/api/push/subscribe")
def push_subscribe(body: SubscriptionIn, session: Session = Depends(get_session)):
    """Apunta este dispositivo y le manda un primer aviso para comprobar que llegan."""
    sub = notify_service.subscribe(session, body.endpoint, body.keys.p256dh, body.keys.auth)
    sent = notify_service.push(
        session,
        {"title": "Avisos activados", "body": "Aquí te llegará cada mañana el plan del día.", "url": "/?avisos"},
        only=sub,
    )
    return {"ok": True, "delivered": sent == 1}


@router.post("/api/push/unsubscribe")
def push_unsubscribe(body: EndpointIn, session: Session = Depends(get_session)):
    notify_service.unsubscribe(session, body.endpoint)
    return {"ok": True}
