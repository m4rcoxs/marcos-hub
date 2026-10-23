"""Proyectos: una ficha por proyecto con su progreso, el enlace principal y
una lista de enlaces, correos, teléfonos y datos sueltos. Solo la web."""

import re
from urllib.parse import urlsplit

from sqlmodel import Session, col, func, select

from app.event_bus import bus
from app.models import Project
from app.timeutil import now_utc

STATUSES = ("active", "paused", "done")
KINDS = ("link", "email", "phone", "text")
_SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*:(?!\d)", re.IGNORECASE)


class ProjectNotFound(Exception):
    pass


class ProjectRuleError(Exception):
    pass


def _notify() -> None:
    bus.publish("projects.changed")


def _get(session: Session, project_id: int) -> Project:
    project = session.get(Project, project_id)
    if project is None:
        raise ProjectNotFound(f"No existe el proyecto {project_id}")
    return project


def safe_url(value: str) -> str:
    """El enlace tal cual se abrirá. Sin esquema se le pone https:// ("github.com/x"
    → "https://github.com/x"); solo se admiten http y https, para que un enlace
    nunca pueda ejecutar código en la web (javascript:…)."""
    value = (value or "").strip()
    if not value:
        return ""
    # ¿Trae ya esquema ("javascript:", "https:")? "web.com:8080" no cuenta: es un puerto.
    if not _SCHEME.match(value):
        value = "https://" + value
    parts = urlsplit(value)
    if parts.scheme.lower() not in ("http", "https") or not parts.netloc:
        raise ProjectRuleError(f"No parece un enlace válido: {value}")
    return value


def _clean_items(items: list[dict]) -> list[dict]:
    cleaned = []
    for item in items:
        kind = item.get("kind")
        if kind not in KINDS:
            raise ProjectRuleError(f"Tipo de dato desconocido: {kind}")
        value = (item.get("value") or "").strip()
        if kind == "link":
            value = safe_url(value)
        cleaned.append(
            {
                "id": str(item.get("id") or "")[:40],
                "kind": kind,
                "label": (item.get("label") or "").strip()[:80],
                "value": value,
            }
        )
    return cleaned


def list_projects(session: Session) -> list[Project]:
    return list(session.exec(select(Project).order_by(col(Project.position), col(Project.id))))


def create(session: Session, name: str, **fields) -> Project:
    last = session.exec(select(func.max(Project.position))).one()
    project = Project(name=name.strip(), position=(last + 1.0) if last is not None else 0.0)
    _apply(project, fields)
    session.add(project)
    session.commit()
    session.refresh(project)
    _notify()
    return project


def update(session: Session, project_id: int, **changes) -> Project:
    """`changes` solo trae lo que se quiere tocar; `items` sustituye la lista entera."""
    project = _get(session, project_id)
    _apply(project, changes)
    project.updated_at = now_utc()
    session.add(project)
    session.commit()
    session.refresh(project)
    _notify()
    return project


def _apply(project: Project, fields: dict) -> None:
    for key, value in fields.items():
        if key == "url":
            value = safe_url(value)
        elif key == "items":
            value = _clean_items(value)
        elif key == "status" and value not in STATUSES:
            raise ProjectRuleError(f"Estado no válido: {value}")
        elif isinstance(value, str):
            value = value.strip()
        setattr(project, key, value)


def delete(session: Session, project_id: int) -> None:
    session.delete(_get(session, project_id))
    session.commit()
    _notify()
