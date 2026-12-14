"""Hábitos: la API de la web, los pasos del iPhone, el asistente y los botones de Telegram."""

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
    """La BD de pruebas es compartida: cada test parte de los mismos hábitos, sin días."""
    for h in client.get("/api/habits").json()["habits"]:
        client.delete(f"/api/habits/{h['id']}")
    for h in [
        {"name": "Dormir más de 8 horas", "color": "purple", "goal": 5, "ask": "morning"},
        {"name": "Hacer deporte", "color": "green", "goal": 3},
        {"name": "Leer", "color": "orange", "goal": 5},
    ]:
        client.post("/api/habits", json=h)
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


def test_steps_from_the_iphone_mark_the_steps_habit(client, monkeypatch):
    from app.config import get_settings

    habits = _reset(client)
    today = now_local().date()
    url = "/api/health/steps"
    assert client.post(url, json={"steps": 12000}).status_code == 404  # sin HEALTH_SECRET, apagado

    monkeypatch.setattr(get_settings(), "health_secret", "pas0s")
    assert client.post(url, json={"steps": 12000}).status_code == 403
    auth = {"Authorization": "Bearer pas0s"}

    # Sin hábito de pasos, se crea; con menos de 10.000 no se marca.
    assert "10.000 pasos" not in habits
    result = client.post(url, json={"steps": "8432,0".replace(",", ".")}, headers=auth).json()
    assert result == {"habit": "10.000 pasos", "day": today.isoformat(), "steps": 8432, "done": False}
    result = client.post(url, json={"steps": 10250.4}, headers=auth).json()
    assert result["done"] and result["steps"] == 10250
    # Más tarde con menos pasos (otro conteo) no baja ni lo desmarca.
    result = client.post(url, json={"steps": 50}, headers=auth).json()
    assert result["done"] and result["steps"] == 10250
    summary = client.get("/api/habits").json()
    assert summary["steps"][today.isoformat()] == 10250 and summary["steps_goal"] == 10000

    yesterday = today - timedelta(days=1)
    client.post(url, json={"steps": 11000, "day": yesterday.isoformat()}, headers=auth)
    steps = next(h for h in client.get("/api/habits").json()["habits"] if h["ask"] == "health")
    assert steps["streak"] == 2
    future = client.post(url, json={"steps": 11000, "day": (today + timedelta(days=1)).isoformat()}, headers=auth)
    assert future.status_code == 400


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


def test_assistant_logs_habits(client):
    _reset(client)
    tools = ToolExecutor(get_calendar_service())
    today = now_local().date().isoformat()

    result = asyncio.run(tools.execute("log_habit", {"habit": "deporte"}))
    assert result["ok"] and result["habit"] == "Hacer deporte" and result["done"]
    assert not asyncio.run(tools.execute("log_mood", {"value": 2}))["ok"]  # la energía ya no se apunta
    assert not asyncio.run(tools.execute("log_habit", {"habit": "tocar la guitarra"}))["ok"]

    summary = client.get("/api/habits").json()
    assert today in next(h for h in summary["habits"] if h["name"] == "Hacer deporte")["days"]
    assert "mood" not in summary

    # Y la IA lo ve en su contexto.
    from app.agent.prompts import build_context

    with Session(engine) as session:
        context = build_context(session, get_calendar_service())
    assert "Hacer deporte: hecho hoy" in context and "Energía" not in context


def test_weekly_summary_counts_rings(client):
    habits = _reset(client)
    today = now_local().date()
    client.put(f"/api/habits/{habits['Leer']['id']}/days/{today}", json={"done": True})
    with Session(engine) as session:
        week = checkin.gather_week(session, get_calendar_service())
    assert any(line.startswith("Leer: 1 de 5") for line in week.habits)
    assert "Energía" not in checkin.week_fallback(week)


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


def test_morning_buttons_only_for_sleep(client):
    habits = _reset(client)
    client.post("/api/habits", json={"name": "10.000 pasos", "ask": "health"})
    today = now_local().date()
    text, markup = habit_prompt("morning", today)
    # Solo los hábitos de la mañana (el sueño): ni energía ni los que marca Salud.
    assert markup["inline_keyboard"] == [[{"text": "⬜️ Dormir más de 8 horas", "callback_data": f"h:{habits['Dormir más de 8 horas']['id']}:{today}"}]]
    assert "Dormir más de 8 horas" in text and "energía" not in text

    evening = habit_prompt("evening", today)[1]["inline_keyboard"]
    assert [r[0]["text"] for r in evening] == ["⬜️ Hacer deporte", "⬜️ Leer"]

    bot, calls = _bot()
    _tap(bot, f"h:{habits['Dormir más de 8 horas']['id']}:{today}", markup)
    edited = next(p for m, p in calls if m == "editMessageReplyMarkup")
    assert edited["reply_markup"]["inline_keyboard"][0][0]["text"] == "✅ Dormir más de 8 horas"
    assert today.isoformat() in client.get("/api/habits").json()["habits"][0]["days"]
    assert not [p for m, p in calls if m == "sendMessage"]


def test_old_energy_buttons_disappear_and_strangers_are_ignored(client):
    habits = _reset(client)
    today = now_local().date()
    sleep = f"h:{habits['Dormir más de 8 horas']['id']}:{today}"
    old = {"inline_keyboard": [[{"text": "⬜️ Dormir", "callback_data": sleep}], [{"text": f"{v}", "callback_data": f"m:{v}:{today}"} for v in range(1, 6)]]}

    bot, calls = _bot()
    _tap(bot, f"m:2:{today}", old, chat_id=999)
    assert calls == []

    _tap(bot, f"m:2:{today}", old)
    answer = next(p for m, p in calls if m == "answerCallbackQuery")
    assert answer["text"] == "Ese botón ya no vale."
    edited = next(p for m, p in calls if m == "editMessageReplyMarkup")
    assert [[b["callback_data"] for b in row] for row in edited["reply_markup"]["inline_keyboard"]] == [[sleep]]
    assert not [p for m, p in calls if m == "sendMessage"]


def test_checkin_and_buttons_go_in_one_message(client):
    _reset(client)
    bot, calls = _bot()
    asyncio.run(bot.send_checkin("morning", habits="morning"))
    sent = [p for m, p in calls if m == "sendMessage"]
    assert len(sent) == 1
    assert "Buenos días" in sent[0]["text"] and "Toca «Dormir más de 8 horas»" in sent[0]["text"]
    assert sent[0]["reply_markup"]["inline_keyboard"][0][0]["text"] == "⬜️ Dormir más de 8 horas"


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


def test_completing_a_task_marks_studying(client):
    """Hacer una tarea marca hoy el hábito de estudiar; deshacerla lo
    desmarca si era la única de hoy."""
    _reset(client)
    today = now_local().date().isoformat()

    def studied():
        habits = client.get("/api/habits").json()["habits"]
        study = [h for h in habits if h["name"] == "Estudiar"]
        return bool(study) and today in study[0]["days"]

    for t in client.get("/api/tasks?archived=true").json():  # que no quede ninguna hecha hoy de otros tests
        client.delete(f"/api/tasks/{t['id']}")
    first = client.post("/api/tasks", json={"title": "Ejercicios de redes"}).json()
    second = client.post("/api/tasks", json={"title": "Leer tema 4"}).json()
    client.patch(f"/api/tasks/{first['id']}", json={"completed": True})
    assert studied()  # no existía: se crea
    client.patch(f"/api/tasks/{second['id']}", json={"completed": True})
    client.patch(f"/api/tasks/{second['id']}", json={"completed": False})
    assert studied()  # queda otra hecha hoy
    client.patch(f"/api/tasks/{first['id']}", json={"completed": False})
    assert not studied()
