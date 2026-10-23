"""Hábitos y energía: la API de la web, el asistente y los botones de Telegram."""

import asyncio
from datetime import timedelta

from sqlmodel import Session

from app.agent import checkin
from app.agent.tools import ToolExecutor
from app.config import Settings
from app.db import engine
from app.integrations.telegram import TelegramBot, habit_prompt
from app.services.calendar_service import get_calendar_service
from app.timeutil import now_local


def _reset(client):
    """La BD de pruebas es compartida: cada test parte de los hábitos iniciales, sin días ni energía."""
    today = now_local().date()
    for h in client.get("/api/habits").json()["habits"]:
        client.delete(f"/api/habits/{h['id']}")
    for h in [
        {"name": "Dormir más de 8 horas", "color": "purple", "goal": 5, "ask": "morning"},
        {"name": "Hacer deporte", "color": "green", "goal": 3},
        {"name": "Leer", "color": "orange", "goal": 5},
    ]:
        client.post("/api/habits", json=h)
    for back in range(14):
        client.put(f"/api/habits/mood/{today - timedelta(days=back)}", json={"value": None})
    return {h["name"]: h for h in client.get("/api/habits").json()["habits"]}


def test_first_time_brings_default_habits(client):
    names = [h["name"] for h in client.get("/api/habits").json()["habits"]]
    assert "Dormir más de 8 horas" in names


def test_mark_days_week_and_streak(client):
    habits = _reset(client)
    today = now_local().date()
    hid = habits["Leer"]["id"]
    for back in (0, 1, 2):
        summary = client.put(f"/api/habits/{hid}/days/{today - timedelta(days=back)}", json={"done": True}).json()
    leer = next(h for h in summary["habits"] if h["id"] == hid)
    assert leer["streak"] == 3
    monday = today - timedelta(days=today.weekday())
    assert summary["week_start"] == monday.isoformat()
    assert leer["days"] == sorted(d.isoformat() for d in (today - timedelta(days=b) for b in (0, 1, 2)) if d >= monday)

    # Hoy sin marcar: la racha sigue viva desde ayer.
    summary = client.put(f"/api/habits/{hid}/days/{today}", json={"done": False}).json()
    assert next(h for h in summary["habits"] if h["id"] == hid)["streak"] == 2

    # Otra semana se pide con ?week= y el futuro no se puede marcar.
    last = client.get(f"/api/habits?week={today - timedelta(days=7)}").json()
    assert last["week_start"] == (monday - timedelta(days=7)).isoformat()
    future = client.put(f"/api/habits/{hid}/days/{today + timedelta(days=1)}", json={"done": True})
    assert future.status_code == 400


def test_mood_from_1_to_5(client):
    _reset(client)
    today = now_local().date()
    summary = client.put(f"/api/habits/mood/{today}", json={"value": 4}).json()
    assert summary["mood"][today.isoformat()] == 4 and summary["mood_average"] == 4
    assert client.put(f"/api/habits/mood/{today}", json={"value": 6}).status_code == 422
    summary = client.put(f"/api/habits/mood/{today}", json={"value": None}).json()
    assert today.isoformat() not in summary["mood"]


def test_edit_delete_and_undo_keeps_history(client):
    habits = _reset(client)
    today = now_local().date()
    hid = habits["Hacer deporte"]["id"]
    client.put(f"/api/habits/{hid}/days/{today}", json={"done": True})
    old = today - timedelta(days=40)
    client.put(f"/api/habits/{hid}/days/{old}", json={"done": True})

    summary = client.patch(f"/api/habits/{hid}", json={"name": " Gimnasio ", "goal": 4, "ask": "morning"}).json()
    gym = next(h for h in summary["habits"] if h["id"] == hid)
    assert (gym["name"], gym["goal"], gym["ask"]) == ("Gimnasio", 4, "morning")
    assert client.patch(f"/api/habits/{hid}", json={"goal": 8}).status_code == 422
    assert client.patch(f"/api/habits/{hid}", json={"color": "blue"}).status_code == 422

    result = client.delete(f"/api/habits/{hid}").json()
    assert hid not in [h["id"] for h in result["habits"]]
    assert result["deleted"]["days"] == [old.isoformat(), today.isoformat()]
    assert client.delete(f"/api/habits/{hid}").status_code == 404

    # Deshacer = volver a crearlo con todos sus días.
    restored = client.post("/api/habits", json=result["deleted"]).json()
    gym = next(h for h in restored["habits"] if h["name"] == "Gimnasio")
    assert gym["days"] == [today.isoformat()] and gym["goal"] == 4


def test_assistant_logs_habits_and_mood(client):
    _reset(client)
    tools = ToolExecutor(get_calendar_service())
    today = now_local().date().isoformat()

    result = asyncio.run(tools.execute("log_habit", {"habit": "deporte"}))
    assert result["ok"] and result["habit"] == "Hacer deporte" and result["done"]
    assert asyncio.run(tools.execute("log_mood", {"value": 2}))["ok"]
    assert not asyncio.run(tools.execute("log_mood", {"value": 9}))["ok"]
    assert not asyncio.run(tools.execute("log_habit", {"habit": "tocar la guitarra"}))["ok"]

    summary = client.get("/api/habits").json()
    assert today in next(h for h in summary["habits"] if h["name"] == "Hacer deporte")["days"]
    assert summary["mood"][today] == 2

    # Y la IA lo ve en su contexto.
    from app.agent.prompts import build_context

    with Session(engine) as session:
        context = build_context(session, get_calendar_service())
    assert "Hacer deporte: hecho hoy" in context and "Energía de hoy: 2 de 5" in context


def test_weekly_summary_counts_rings(client):
    habits = _reset(client)
    today = now_local().date()
    client.put(f"/api/habits/{habits['Leer']['id']}/days/{today}", json={"done": True})
    client.put(f"/api/habits/mood/{today}", json={"value": 3})
    with Session(engine) as session:
        week = checkin.gather_week(session, get_calendar_service())
    assert any(line.startswith("Leer: 1 de 5") for line in week.habits)
    assert week.mood_average == 3
    assert "Energía media" in checkin.week_fallback(week)


# ── Telegram ────────────────────────────────────────────────────────
def _bot(llm=None):
    bot = TelegramBot(Settings(telegram_bot_token="t", telegram_chat_id="42"), llm, get_calendar_service())
    calls: list[tuple[str, dict]] = []

    async def fake_call(method, **params):
        calls.append((method, params))
        return {}

    bot._call = fake_call
    return bot, calls


def _tap(bot, data: str, markup: dict, chat_id: int = 42):
    query = {
        "id": "q1",
        "data": data,
        "message": {"message_id": 7, "chat": {"id": chat_id}, "reply_markup": markup},
    }
    asyncio.run(bot.handle_update({"update_id": 1, "callback_query": query}))


def test_morning_buttons_for_sleep_and_energy(client):
    habits = _reset(client)
    today = now_local().date()
    text, markup = habit_prompt("morning", today)
    rows = markup["inline_keyboard"]
    # Solo los hábitos de la mañana (el sueño) y una fila con la energía del 1 al 5.
    assert [b["text"] for b in rows[0]] == ["⬜️ Dormir más de 8 horas"]
    assert [b["callback_data"] for b in rows[-1]] == [f"m:{v}:{today}" for v in range(1, 6)]
    assert "1 (no tengo ganas de nada)" in text and "5 (enérgico)" in text

    evening = habit_prompt("evening", today)[1]["inline_keyboard"]
    assert [r[0]["text"] for r in evening] == ["⬜️ Hacer deporte", "⬜️ Leer"]

    bot, calls = _bot()
    _tap(bot, f"h:{habits['Dormir más de 8 horas']['id']}:{today}", markup)
    edited = next(p for m, p in calls if m == "editMessageReplyMarkup")
    assert edited["reply_markup"]["inline_keyboard"][0][0]["text"] == "✅ Dormir más de 8 horas"
    assert today.isoformat() in client.get("/api/habits").json()["habits"][0]["days"]

    calls.clear()
    _tap(bot, f"m:4:{today}", markup)
    edited = next(p for m, p in calls if m == "editMessageReplyMarkup")
    assert [b["text"] for b in edited["reply_markup"]["inline_keyboard"][-1]][3] == "✅ 4"
    assert client.get("/api/habits").json()["mood"][today.isoformat()] == 4
    assert not [p for m, p in calls if m == "sendMessage"]  # con 4 no hace falta decir nada


def test_low_energy_gets_a_gentle_answer_and_strangers_are_ignored(client):
    _reset(client)
    today = now_local().date()
    markup = habit_prompt("morning", today)[1]

    bot, calls = _bot()
    _tap(bot, f"m:2:{today}", markup, chat_id=999)
    assert calls == []

    _tap(bot, f"m:2:{today}", markup)
    sent = [p["text"] for m, p in calls if m == "sendMessage"]
    assert sent and "día flojo" in sent[0]
    # Volver a pulsar lo mismo no repite el mensaje.
    calls.clear()
    _tap(bot, f"m:2:{today}", markup)
    assert not [p for m, p in calls if m == "sendMessage"]


def test_webhook_learns_to_receive_button_taps_once(client):
    from app.integrations.telegram import UPDATES_KEY
    from app.kv import kv_set

    kv_set(UPDATES_KEY, "")
    bot, calls = _bot()

    async def fake_call(method, **params):
        calls.append((method, params))
        if method == "getWebhookInfo":
            return {"url": "https://hub.example/api/telegram/webhook", "allowed_updates": ["message"]}
        return {}

    bot._call = fake_call
    assert asyncio.run(bot.ensure_updates()) is True
    assert asyncio.run(bot.ensure_updates()) is False
    webhook = next(p for m, p in calls if m == "setWebhook")
    assert webhook["url"] == "https://hub.example/api/telegram/webhook"
    assert "callback_query" in webhook["allowed_updates"]
