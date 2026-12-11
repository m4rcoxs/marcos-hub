"""Ayudas (becas, transporte, vivienda…). Solo la web: el asistente y
Telegram no las tocan. Cada ruta que cambia algo devuelve la lista entera."""

from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.db import get_session
from app.schemas import Name
from app.services import aid_service
from app.services.aid_service import AidNotFound, AidRuleError
from app.services.task_service import TaskRuleError

router = APIRouter(prefix="/api/aids", tags=["aids"])

Category = Literal["becas", "transporte", "vivienda", "otras"]
Status = Literal["", "interesa", "pedida", "concedida", "descartada"]


class AidCreate(BaseModel):
    name: Name
    org: str = Field(default="", max_length=120)
    category: Category = "becas"
    description: str = Field(default="", max_length=2000)
    amount: str = Field(default="", max_length=120)
    who: str = Field(default="", max_length=600)
    url: str = Field(default="", max_length=2000)
    opens: date | None = None
    closes: date | None = None
    always_open: bool = False
    note: str = Field(default="", max_length=200)
    status: Status = "interesa"  # lo que se apunta a mano es porque interesa


class AidUpdate(BaseModel):
    name: Name | None = None
    org: str | None = Field(default=None, max_length=120)
    category: Category | None = None
    description: str | None = Field(default=None, max_length=2000)
    amount: str | None = Field(default=None, max_length=120)
    who: str | None = Field(default=None, max_length=600)
    url: str | None = Field(default=None, max_length=2000)
    opens: date | None = None
    closes: date | None = None
    always_open: bool | None = None
    note: str | None = Field(default=None, max_length=200)
    status: Status | None = None
    review: Literal[False] | None = None  # aceptar una propuesta (nunca al revés)


class AidRestore(AidCreate):
    """Todo lo que tenía, para que "Deshacer" la deje igual."""

    status: Status = ""
    watch_url: str = Field(default="", max_length=2000)
    review: bool = False
    source: Literal["catalog", "manual", "boe", "boja", "uma"] = "manual"
    task_id: int | None = None
    position: float = 0.0
    checked_at: datetime | None = None
    changed_at: datetime | None = None
    change_note: str = Field(default="", max_length=200)


class ProfileIn(BaseModel):
    profile: str = Field(min_length=1, max_length=1000)


def _error(exc: Exception) -> HTTPException:
    return HTTPException(status_code=404 if isinstance(exc, AidNotFound) else 422, detail=str(exc))


@router.get("")
def list_aids(session: Session = Depends(get_session)):
    return aid_service.summary(session)


@router.post("", status_code=201)
def create_aid(body: AidCreate, session: Session = Depends(get_session)):
    fields = body.model_dump()
    name = fields.pop("name")
    try:
        aid_service.create(session, name, **fields)
    except AidRuleError as exc:
        raise _error(exc) from exc
    return aid_service.summary(session)


@router.patch("/{aid_id}")
def update_aid(aid_id: int, body: AidUpdate, session: Session = Depends(get_session)):
    # Las fechas sí admiten null (quitar el plazo); el resto, no.
    changes = {
        k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None or k in ("opens", "closes")
    }
    try:
        aid_service.update(session, aid_id, **changes)
    except (AidNotFound, AidRuleError) as exc:
        raise _error(exc) from exc
    return aid_service.summary(session)


@router.delete("/{aid_id}")
def delete_aid(aid_id: int, session: Session = Depends(get_session)):
    try:
        aid_service.delete(session, aid_id)
    except AidNotFound as exc:
        raise _error(exc) from exc
    return aid_service.summary(session)


@router.post("/restore", status_code=201)
def restore_aid(body: AidRestore, session: Session = Depends(get_session)):
    fields = body.model_dump()
    for key in ("checked_at", "changed_at"):
        if fields[key] is not None and fields[key].tzinfo is not None:
            fields[key] = fields[key].astimezone(timezone.utc).replace(tzinfo=None)
    try:
        aid_service.restore(session, fields)
    except AidRuleError as exc:
        raise _error(exc) from exc
    return aid_service.summary(session)


@router.post("/{aid_id}/deadline")
def add_deadline(aid_id: int, session: Session = Depends(get_session)):
    """"Apuntar el plazo": crea la entrega."""
    try:
        aid_service.add_deadline(session, aid_id)
    except (AidNotFound, AidRuleError, TaskRuleError) as exc:
        raise _error(exc) from exc
    return aid_service.summary(session)


@router.put("/profile")
def set_profile(body: ProfileIn, session: Session = Depends(get_session)):
    aid_service.set_profile(body.profile)
    return aid_service.summary(session)
