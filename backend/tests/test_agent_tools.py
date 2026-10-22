"""Lo que el asistente puede hacer además de tareas: suscripciones, notas y
noticias (las herramientas, llamadas directamente, sin IA)."""

import asyncio
import json

from app.agent.tools import ToolExecutor
from app.kv import kv_set
from app.services import news_service
from app.services.calendar_service import get_calendar_service


def run(tool: str, **args) -> dict:
    return asyncio.run(ToolExecutor(get_calendar_service()).execute(tool, args))


def test_subscriptions(client):
    added = run("add_subscription", name="Disney+", amount=8.99, period="mensual")
    assert added["ok"]
    sub = next(s for s in added["subscriptions"] if s["name"] == "Disney+")
    assert sub["period"] == "month"

    changed = run("update_subscription", subscription_id=sub["id"], amount=89.9, period="year")
    assert next(s for s in changed["subscriptions"] if s["id"] == sub["id"])["amount"] == 89.9

    assert not run("add_subscription", name="Gratis", amount=-3)["ok"]
    assert not run("update_subscription", subscription_id=999999, amount=1)["ok"]

    gone = run("delete_subscription", subscription_id=sub["id"])
    assert sub["id"] not in [s["id"] for s in gone["subscriptions"]]
    # La web se entera igual que si lo hubiera hecho a mano.
    assert sub["id"] not in [s["id"] for s in client.get("/api/subscriptions").json()["subscriptions"]]


def test_grades_find_the_subject_without_accents(client):
    first = run("add_grade", subject="Química", exam="Parcial 1", grade=7.5)
    assert first["ok"] and first["subject"]["final_grade"] == 7.5
    # "quimica" es la misma asignatura: no se crea otra.
    second = run("add_grade", subject="quimica", exam="Parcial 2", grade="8.5")
    assert second["subject"]["id"] == first["subject"]["id"]
    assert [e["name"] for e in second["subject"]["exams"]] == ["Parcial 1", "Parcial 2"]

    assert not run("add_grade", subject="Química", exam="Mal", grade=11)["ok"]
    listed = run("list_grades")["subjects"]
    assert sum(1 for s in listed if s["name"] == "Química") == 1


def test_news_headlines_only_titles(client):
    kv_set(news_service.DIGEST_KEY, "")
    assert run("news_headlines")["headlines"] == []

    items = [{"title": "Titular", "category": "Economía", "summary": "Largo…", "link": "https://x", "source": "M"}]
    kv_set(news_service.DIGEST_KEY, json.dumps({"date": "2026-10-14", "items": items}))
    assert run("news_headlines")["headlines"] == [{"category": "Economía", "title": "Titular"}]


def test_agent_can_mark_a_task_in_progress(client):
    import asyncio

    from app.agent.tools import ToolExecutor
    from app.services.calendar_service import get_calendar_service

    run = lambda name, **args: asyncio.run(ToolExecutor(get_calendar_service()).execute(name, args))  # noqa: E731
    task = run("add_task", title="Leer el tema 2")["task"]
    updated = run("update_task", task_id=task["id"], in_progress=True)["task"]
    assert updated["in_progress"] is True and updated["title"] == "Leer el tema 2"
