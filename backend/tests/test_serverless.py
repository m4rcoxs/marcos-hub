"""Login, webhook de Telegram y cron: lo que hace falta al publicar la app."""

import pytest

from app import runtime
from app.config import get_settings
from app.kv import kv_set


@pytest.fixture()
def settings(monkeypatch):
    """Permite cambiar la configuración solo durante un test."""
    current = get_settings()

    def change(**values):
        for key, value in values.items():
            monkeypatch.setattr(current, key, value)
        runtime.get_telegram.cache_clear()

    yield change
    monkeypatch.undo()
    runtime.get_telegram.cache_clear()


@pytest.fixture()
def sent(monkeypatch):
    """Sustituye la API de Telegram: guarda lo que se enviaría."""
    from app.integrations.telegram import TelegramBot

    messages: list[tuple[str, str]] = []

    async def fake_call(self, method, **params):
        if method == "sendMessage":
            messages.append((str(params["chat_id"]), params["text"]))
        return {}

    monkeypatch.setattr(TelegramBot, "_call", fake_call)
    return messages


# ── Login ───────────────────────────────────────────────────────────
def test_api_is_closed_without_login(client, settings):
    settings(app_password="secreta")
    assert client.get("/api/tasks").status_code == 401
    assert client.get("/api/status").status_code == 401
    assert client.get("/api/auth/me").json() == {"required": True, "authenticated": False}

    assert client.post("/api/auth/login", json={"password": "secreta"}).status_code == 200
    assert client.get("/api/tasks").status_code == 200
    assert client.get("/api/auth/me").json()["authenticated"] is True

    client.post("/api/auth/logout")
    assert client.get("/api/tasks").status_code == 401


def test_forged_or_expired_session_is_rejected(client, settings):
    settings(app_password="secreta")
    client.cookies.set("hub_session", "9999999999.deadbeef")
    assert client.get("/api/tasks").status_code == 401

    from app import auth

    expired = f"1.{auth._sign(get_settings(), 1)}"
    client.cookies.set("hub_session", expired)
    assert client.get("/api/tasks").status_code == 401


def test_serverless_refuses_to_run_without_password(client, settings):
    settings(serverless=True, app_password="")
    assert client.get("/api/tasks").status_code == 503


def test_serverless_has_no_live_channel(client, settings):
    settings(serverless=True, app_password="secreta")
    client.base_url = "https://testserver"  # en producción la cookie solo viaja por HTTPS
    client.post("/api/auth/login", json={"password": "secreta"})
    assert client.get("/api/events").status_code == 204


# ── Calendario de solo lectura ──────────────────────────────────────
def test_read_only_calendar_cannot_be_modified(client, settings):
    import asyncio

    from app.agent.prompts import build_system_prompt
    from app.agent.tools import ToolExecutor, available_tools
    from app.db import engine
    from app.services.calendar_service import get_calendar_service
    from sqlmodel import Session

    event = client.post("/api/calendar/events", json={"title": "Antes", "start": "2026-10-20T10:00:00"}).json()
    settings(calendar_read_only=True)

    # Por la API…
    assert client.post("/api/calendar/events", json={"title": "x", "start": "2026-10-20T10:00:00"}).status_code == 403
    assert client.delete("/api/calendar/events/" + event["id"]).status_code == 403
    # …pero se sigue pudiendo leer.
    listed = client.get(
        "/api/calendar/events", params={"start": "2026-10-20T00:00:00", "end": "2026-10-21T00:00:00"}
    ).json()
    assert "Antes" in [e["title"] for e in listed]

    # Y por la IA: ni se le ofrecen las herramientas ni funcionan si las inventa.
    names = {t["function"]["name"] for t in available_tools()}
    assert "list_events" in names and not names & {"create_event", "update_event", "delete_event"}
    result = asyncio.run(
        ToolExecutor(get_calendar_service()).execute("delete_event", {"event_id": event["id"]})
    )
    assert result["ok"] is False and "solo lectura" in result["error"]
    with Session(engine) as session:
        assert "SOLO LECTURA" in build_system_prompt(session, get_calendar_service())


# ── Webhook de Telegram ─────────────────────────────────────────────
def update(update_id: int, text: str, chat_id: int = 42) -> dict:
    return {"update_id": update_id, "message": {"text": text, "chat": {"id": chat_id}}}


def test_webhook_requires_telegram_secret(client, settings, sent):
    settings(telegram_bot_token="t", telegram_chat_id="42", telegram_webhook_secret="s3cret")
    assert client.post("/api/telegram/webhook", json=update(1, "/hoy")).status_code == 403
    bad = {"X-Telegram-Bot-Api-Secret-Token": "otro"}
    assert client.post("/api/telegram/webhook", json=update(1, "/hoy"), headers=bad).status_code == 403
    assert sent == []


def test_webhook_handles_message_once(client, settings, sent):
    settings(telegram_bot_token="t", telegram_chat_id="42", telegram_webhook_secret="s3cret")
    kv_set("telegram.last_update_id", "100")
    headers = {"X-Telegram-Bot-Api-Secret-Token": "s3cret"}

    r = client.post("/api/telegram/webhook", json=update(101, "/hoy"), headers=headers)
    # Un solo mensaje: el check-in con el botón del sueño pegado.
    assert r.status_code == 200 and len(sent) == 1 and "Dormir más de 8 horas" in sent[0][1]

    # Telegram reintenta el mismo mensaje: no se contesta dos veces.
    r = client.post("/api/telegram/webhook", json=update(101, "/hoy"), headers=headers)
    assert r.json().get("duplicate") is True and len(sent) == 1


def test_webhook_is_off_without_secret(client, settings):
    settings(telegram_bot_token="t", telegram_webhook_secret="")
    assert client.post("/api/telegram/webhook", json=update(1, "hola")).status_code == 404


# ── Cron de check-ins ───────────────────────────────────────────────
def test_cron_sends_due_checkin_only_once(client, settings, sent):
    from app.timeutil import now_local

    now = now_local()
    settings(
        telegram_bot_token="t",
        telegram_chat_id="42",
        cron_secret="cr0n",
        checkin_morning=f"{now:%H:%M}",
        checkin_evening="",
    )
    kv_set("checkin.morning", "")

    assert client.post("/api/cron/tick").status_code == 403
    auth = {"Authorization": "Bearer cr0n"}
    assert client.post("/api/cron/tick", headers=auth).json()["sent"] == ["morning"]
    assert client.get("/api/cron/tick", headers=auth).json()["sent"] == []
    assert len(sent) == 1 and sent[0][0] == "42"  # un solo mensaje, con los botones pegados


def test_calendar_cache_is_not_rewritten_when_nothing_changed(client):
    """La huella de lo descargado va en la base de datos: otra instancia (otro
    servicio recién creado) no vuelve a escribir los mismos eventos."""
    from datetime import datetime, timedelta

    from app.config import get_settings
    from app.integrations.calendar.base import EventData
    from app.services.calendar_service import CalendarService

    start = datetime.now(get_settings().tz).replace(microsecond=0) + timedelta(days=1)
    event = EventData(uid="u1", calendar="Casa", title="Dentista", start=start, end=start + timedelta(hours=1))

    class Remote:
        source = "icloud"
        remote = True

        def __init__(self):
            self.events = [event, event]  # repetido: no debe romper la escritura

        def fetch(self, start, end):
            return list(self.events)

    provider = Remote()
    assert CalendarService(provider).sync_now() is True
    assert CalendarService(provider).sync_now() is False  # instancia nueva, mismos eventos
    provider.events = [event.with_changes(title="Dentista (cambiado)")]
    assert CalendarService(provider).sync_now() is True
    provider.events = []
    assert CalendarService(provider).sync_now() is True  # limpia para los demás tests
