"""Preferencias de la interfaz que se comparten entre dispositivos (iPhone,
iPad y portátil): el color de la app, el orden del menú lateral y los huecos
de la barra de abajo del móvil. Viven en
`kv` como un JSON; el tema claro/oscuro, en cambio, es de cada dispositivo."""

import json
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.kv import kv_get, kv_set

router = APIRouter(prefix="/api/preferences", tags=["preferences"])

KEY = "ui.preferences"
Accent = Literal["blue", "purple", "pink", "orange", "green", "graphite"]


class Preferences(BaseModel):
    accent: Accent = "blue"
    # Vistas del menú en el orden elegido; vacío = el de siempre.
    menu_order: list[str] = Field(default_factory=list, max_length=30)
    # Los cuatro huecos de la barra del móvil (Inicio va en el centro); vacío =
    # los de siempre. La web comprueba que valgan y, si no, usa los de siempre.
    tab_bar: list[str] = Field(default_factory=list, max_length=4)


class PreferencesUpdate(BaseModel):
    accent: Accent | None = None
    menu_order: list[str] | None = Field(default=None, max_length=30)
    tab_bar: list[str] | None = Field(default=None, max_length=4)


def _load() -> Preferences:
    raw = kv_get(KEY)
    try:
        return Preferences.model_validate(json.loads(raw)) if raw else Preferences()
    except ValueError:
        return Preferences()


@router.get("", response_model=Preferences)
def get_preferences():
    return _load()


@router.patch("", response_model=Preferences)
def update_preferences(body: PreferencesUpdate):
    prefs = _load()
    changes = body.model_dump(exclude_none=True)
    for field in ("menu_order", "tab_bar"):
        if field in changes:
            # Sin repetidos ni nombres raros: solo identificadores cortos.
            seen: list[str] = []
            for view in changes[field]:
                if isinstance(view, str) and 0 < len(view) <= 30 and view not in seen:
                    seen.append(view)
            changes[field] = seen
    prefs = prefs.model_copy(update=changes)
    kv_set(KEY, prefs.model_dump_json())
    return prefs
