"""Preferencias compartidas entre dispositivos: color de la app y orden del menú."""

from app.api.preferences import KEY
from app.kv import kv_set


def test_defaults_and_partial_updates(client):
    kv_set(KEY, "")
    assert client.get("/api/preferences").json() == {"accent": "blue", "menu_order": []}

    prefs = client.patch("/api/preferences", json={"accent": "purple"}).json()
    assert prefs == {"accent": "purple", "menu_order": []}

    # Cambiar el orden no toca el color; los repetidos se quitan.
    prefs = client.patch("/api/preferences", json={"menu_order": ["news", "school", "news", ""]}).json()
    assert prefs == {"accent": "purple", "menu_order": ["news", "school"]}
    assert client.get("/api/preferences").json() == prefs


def test_rejects_unknown_colors(client):
    assert client.patch("/api/preferences", json={"accent": "fucsia"}).status_code == 422
