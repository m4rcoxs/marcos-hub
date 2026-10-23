from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlmodel import Session

from app.db import get_session
from app.services import project_service
from app.services.project_service import ProjectNotFound, ProjectRuleError

router = APIRouter(prefix="/api/projects", tags=["projects"])

# Los cinco de siempre o, solo en proyectos, uno elegido a mano (#rrggbb).
Color = Annotated[str, StringConstraints(pattern=r"^(orange|green|purple|pink|yellow|#[0-9a-fA-F]{6})$")]
Status = Literal["active", "paused", "done"]


class Item(BaseModel):
    """Una línea de la ficha: un enlace, un correo, un teléfono o un dato."""

    id: str = Field(default="", max_length=40)
    kind: Literal["link", "email", "phone", "text"]
    label: str = Field(default="", max_length=80)
    value: str = Field(default="", max_length=2000)


class ProjectOut(BaseModel):
    id: int
    name: str
    description: str
    status: Status
    progress: int
    color: Color
    url: str
    items: list[Item]


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=5000)
    status: Status = "active"
    progress: int = Field(default=0, ge=0, le=100)
    color: Color = "orange"
    url: str = Field(default="", max_length=2000)
    items: list[Item] = Field(default_factory=list, max_length=200)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)
    status: Status | None = None
    progress: int | None = Field(default=None, ge=0, le=100)
    color: Color | None = None
    url: str | None = Field(default=None, max_length=2000)
    items: list[Item] | None = Field(default=None, max_length=200)


def _error(exc: Exception) -> HTTPException:
    return HTTPException(status_code=404 if isinstance(exc, ProjectNotFound) else 422, detail=str(exc))


@router.get("", response_model=list[ProjectOut])
def list_projects(session: Session = Depends(get_session)):
    return project_service.list_projects(session)


@router.post("", response_model=ProjectOut, status_code=201)
def create_project(body: ProjectCreate, session: Session = Depends(get_session)):
    fields = body.model_dump()
    name = fields.pop("name")
    try:
        return project_service.create(session, name, **fields)
    except ProjectRuleError as exc:
        raise _error(exc) from exc


@router.patch("/{project_id}", response_model=ProjectOut)
def update_project(project_id: int, body: ProjectUpdate, session: Session = Depends(get_session)):
    # Ningún campo admite null: para vaciar un texto se envía "".
    changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    try:
        return project_service.update(session, project_id, **changes)
    except (ProjectNotFound, ProjectRuleError) as exc:
        raise _error(exc) from exc


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: int, session: Session = Depends(get_session)):
    try:
        project_service.delete(session, project_id)
    except ProjectNotFound as exc:
        raise _error(exc) from exc
    return Response(status_code=204)
