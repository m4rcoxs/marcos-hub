"""Avisos: el panel de la web, las notificaciones al móvil y el cron."""

import pytest
from sqlmodel import Session, delete

from app import runtime
from app.config import get_settings
from app.db import engine
from app.kv import kv_set
from app.models import Notice, PushSubscription
from app.services import notify_service
from app.timeutil import now_local


@pytest.fixture()
def pushed(monkeypatch):
    """Sustituye el envío real: guarda (endpoint, aviso). El endpoint que
    acaba en /gone hace como un dispositivo que ya no existe."""
    with Session(engine) as session:
        session.execute(delete(Notice))
        session.execute(delete(PushSubscription))
        session.commit()
    sent: list[tuple[str, dict]] = []

    def fake_send(sub, payload):
        sent.append((sub.endpoint, payload))
        return not sub.endpoint.endswith("/gone")

    monkeypatch.setattr(notify_service, "_send", fake_send)
    return sent


def _subscribe(client, endpoint="https://push.example/abc"):
    return client.post("/api/push/subscribe", json={"endpoint": endpoint, "keys": {"p256dh": "k", "auth": "a"}})


def test_vapid_key_is_created_once(client):
    key = client.get("/api/push/key").json()["key"]
    assert key and client.get("/api/push/key").json()["key"] == key
    assert len(notify_service.vapid_keys()[0]) > 40


def test_subscribing_sends_a_first_notice_and_can_be_undone(client, pushed):
    assert _subscribe(client).json() == {"ok": True, "delivered": True}
    assert pushed[-1][0] == "https://push.example/abc" and pushed[-1][1]["title"] == "Avisos activados"
    assert _subscribe(client, "http://inseguro.example").status_code == 422  # solo https
    _subscribe(client)  # el mismo dispositivo otra vez: no se duplica
    with Session(engine) as session:
        assert notify_service.device_count(session) == 1
    client.post("/api/push/unsubscribe", json={"endpoint": "https://push.example/abc"})
    with Session(engine) as session:
        assert notify_service.device_count(session) == 0


def test_published_notice_goes_to_the_panel_and_every_device(client, pushed):
    _subscribe(client)
    pushed.clear()
    with Session(engine) as session:
        notify_service.subscribe(session, "https://push.example/gone", "k", "a")  # sin el primer aviso
        notify_service.publish(session, "morning", "☀️ Tu plan de hoy", "Hoy dale una hora a Física.", now_local().date())
        # El dispositivo que ya no existe se olvida.
        assert notify_service.device_count(session) == 1
    assert {endpoint for endpoint, _ in pushed} == {"https://push.example/abc", "https://push.example/gone"}
    assert pushed[0][1]["url"] == "/?avisos"

    panel = client.get("/api/notices").json()
    assert panel["unread"] == 1 and panel["items"][0]["body"] == "Hoy dale una hora a Física."
    assert panel["items"][0]["created_at"].endswith("Z")
    assert client.post("/api/notices/read").json()["unread"] == 0


def test_cron_morning_goes_to_notices_not_telegram_once_a_device_is_on(client, pushed, monkeypatch):
    from app.integrations.telegram import TelegramBot

    messages = []

    async def fake_call(self, method, **params):
        if method == "sendMessage":
            messages.append(params["text"])
        return {}

    monkeypatch.setattr(TelegramBot, "_call", fake_call)
    settings = get_settings()
    now = now_local()
    for key, value in {
        "telegram_bot_token": "t",
        "telegram_chat_id": "42",
        "cron_secret": "cr0n",
        "checkin_morning": f"{now:%H:%M}",
        "checkin_evening": "",
    }.items():
        monkeypatch.setattr(settings, key, value)
    runtime.get_telegram.cache_clear()
    auth = {"Authorization": "Bearer cr0n"}
    try:
        _subscribe(client)
        pushed.clear()
        kv_set("checkin.morning", "")
        assert client.post("/api/cron/tick", headers=auth).json()["sent"] == ["morning"]
        assert [p["title"] for _, p in pushed] == ["☀️ Tu plan de hoy"]
        assert "Buenos días" in client.get("/api/notices").json()["items"][0]["body"]
        assert messages == []  # con un dispositivo activado, Telegram no repite el aviso

        # Sin dispositivos, el aviso va al panel y también a Telegram.
        client.post("/api/push/unsubscribe", json={"endpoint": "https://push.example/abc"})
        kv_set("checkin.morning", "")
        assert client.post("/api/cron/tick", headers=auth).json()["sent"] == ["morning"]
        assert len(messages) == 1 and "Buenos días" in messages[0]
        assert client.get("/api/notices").json()["unread"] == 2
    finally:
        monkeypatch.undo()
        runtime.get_telegram.cache_clear()


def test_a_notice_stays_until_ticked_and_undo_puts_it_back(client, pushed):
    with Session(engine) as session:
        old = notify_service.publish(session, "weekly", "📊 Tu semana", "Semana tranquila.", now_local().date())
        notify_service.publish(session, "morning", "☀️ Tu plan de hoy", "Física, una hora.", now_local().date())
        old_id = old.id
    pushed.clear()
    first = client.get("/api/notices").json()["items"]
    gone = next(n for n in first if n["id"] == old_id)

    after = client.delete(f"/api/notices/{old_id}").json()
    assert [n["title"] for n in after["items"]] == ["☀️ Tu plan de hoy"]
    assert client.delete(f"/api/notices/{old_id}").status_code == 404

    # Deshacer: vuelve igual y en su sitio, sin mandarse otra vez al móvil.
    back = client.post("/api/notices/restore", json={k: v for k, v in gone.items() if k != "id"}).json()
    assert [(n["title"], n["created_at"]) for n in back["items"]] == [(n["title"], n["created_at"]) for n in first]
    assert pushed == []
