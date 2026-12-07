"""Registro de errores (Ajustes → Errores): lo que anota el servidor, los
fallos sin capturar y los de la web; repetidos juntos y sin claves."""

import logging

from fastapi.testclient import TestClient
from sqlmodel import Session, delete

from app.db import engine
from app.main import app
from app.models import ErrorLog


def _clean():
    with Session(engine) as session:
        session.execute(delete(ErrorLog))
        session.commit()


def test_warnings_are_kept_and_repeats_are_grouped(client):
    _clean()
    log = logging.getLogger("app.services.news_service")
    log.warning("Noticias: no se pudo leer %s: tardó %s s", "Marca", 8.2)
    log.warning("Noticias: no se pudo leer %s: tardó %s s", "Marca", 9.7)
    logging.getLogger("app.integrations.telegram").info("esto no es un error")

    rows = client.get("/api/errors").json()
    assert len(rows) == 1
    row = rows[0]
    assert (row["area"], row["level"], row["count"]) == ("Noticias", "aviso", 2)
    assert row["message"].endswith("tardó 9.7 s")  # el último


def test_secrets_never_reach_the_log(client, monkeypatch):
    from app.config import get_settings

    _clean()
    monkeypatch.setattr(get_settings(), "telegram_bot_token", "123456:SECRETO-DE-TELEGRAM")
    try:
        raise RuntimeError("fallo en https://api.telegram.org/bot123456:SECRETO-DE-TELEGRAM/sendMessage")
    except RuntimeError:
        logging.getLogger("app.integrations.telegram").exception("Telegram: no se pudo enviar")
    logging.getLogger("app.db").error("postgresql://postgres.abc:mi-clave@pooler:6543/postgres no responde")

    rows = client.get("/api/errors").json()
    text = str(rows)
    assert "SECRETO" not in text and "mi-clave" not in text
    telegram = next(r for r in rows if r["area"] == "Telegram")
    assert telegram["level"] == "error" and "bot•••/sendMessage" in telegram["detail"]


def test_unexpected_server_errors_are_kept_with_their_section(monkeypatch):
    from app.services import habit_service

    _clean()

    def boom(*args, **kwargs):
        raise ValueError("algo raro")

    monkeypatch.setattr(habit_service, "summary", boom)
    with TestClient(app, raise_server_exceptions=False) as c:
        assert c.get("/api/habits").status_code == 500
        rows = c.get("/api/errors").json()
    assert rows[0]["area"] == "Hábitos"
    assert "GET /api/habits: ValueError: algo raro" in rows[0]["message"]
    assert "Traceback" in rows[0]["detail"]


def test_web_errors_resolve_and_undo(client):
    _clean()
    ua = {"user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1"}
    body = {"message": "TypeError: x is undefined", "detail": "at Habits", "path": "/habitos", "touch": True}
    assert client.post("/api/errors/report", json=body, headers=ua).status_code == 204
    [row] = client.get("/api/errors").json()
    assert row["area"].startswith("Web · iPhone") and "En: /habitos" in row["detail"]

    assert client.post(f"/api/errors/{row['id']}/resolve").json() == []
    assert len(client.post(f"/api/errors/{row['id']}/reopen").json()) == 1
    # Resuelto y vuelve a pasar: reaparece.
    client.post(f"/api/errors/{row['id']}/resolve")
    client.post("/api/errors/report", json=body, headers=ua)
    [again] = client.get("/api/errors").json()
    assert again["id"] == row["id"] and again["count"] == 2
    assert client.post("/api/errors/999999/resolve").status_code == 404
