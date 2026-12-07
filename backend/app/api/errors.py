from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.auth import device_name
from app.db import get_session
from app.services import error_service

router = APIRouter(prefix="/api/errors", tags=["errors"])


class ErrorOut(BaseModel):
    id: int
    origin: str
    area: str
    level: str
    message: str
    detail: str
    count: int
    first_seen: str
    last_seen: str


class WebError(BaseModel):
    message: str = Field(max_length=2000)
    detail: str = Field(default="", max_length=20000)
    path: str = Field(default="", max_length=300)
    touch: bool = False
    standalone: bool = False


def _list(session: Session) -> list[dict]:
    # En la BD van en UTC sin zona: con "Z" el navegador las pasa a la hora de aquí.
    return [
        {**row.model_dump(), "first_seen": row.first_seen.isoformat() + "Z", "last_seen": row.last_seen.isoformat() + "Z"}
        for row in error_service.open_errors(session)
    ]


@router.get("", response_model=list[ErrorOut])
def list_errors(session: Session = Depends(get_session)):
    """Los que no están resueltos, el más reciente primero."""
    return _list(session)


@router.post("/{error_id}/resolve", response_model=list[ErrorOut])
def resolve(error_id: int, session: Session = Depends(get_session)):
    if not error_service.set_resolved(session, error_id, True):
        raise HTTPException(404, "Ese error ya no existe")
    return _list(session)


@router.post("/{error_id}/reopen", response_model=list[ErrorOut])
def reopen(error_id: int, session: Session = Depends(get_session)):
    """El "Deshacer" de marcarlo como resuelto."""
    if not error_service.set_resolved(session, error_id, False):
        raise HTTPException(404, "Ese error ya no existe")
    return _list(session)


@router.post("/report", status_code=204)
def report(body: WebError, request: Request):
    """Un fallo de la web en un dispositivo (la pantalla que no carga, un
    error de JavaScript)."""
    device = device_name(request.headers.get("user-agent", ""), body.touch, body.standalone)
    detail = "\n".join(part for part in (f"En: {body.path}" if body.path else "", body.detail) if part)
    error_service.record("web", f"Web · {device}", "error", body.message, detail)
