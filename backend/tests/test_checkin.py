"""Reglas de planificación y contenido de los check-ins (sin Telegram ni IA)."""

from datetime import date, timedelta

from sqlmodel import Session

from app.agent import checkin
from app.db import engine
from app.services.calendar_service import get_calendar_service
from app.timeutil import now_local


def test_cannot_plan_past_delivery(client):
    today = now_local().date()
    tomorrow = (today + timedelta(days=1)).isoformat()
    later = (today + timedelta(days=3)).isoformat()

    task = client.post("/api/tasks", json={"title": "Trabajo de historia", "due_date": tomorrow}).json()

    # Mover el plan más allá de la entrega se rechaza…
    r = client.patch(f"/api/tasks/{task['id']}", json={"planned_date": later})
    assert r.status_code == 400 and "entrega" in r.json()["detail"]

    # …pero hasta la entrega sí se puede.
    r = client.patch(f"/api/tasks/{task['id']}", json={"planned_date": tomorrow})
    assert r.status_code == 200 and r.json()["planned_date"] == tomorrow

    # Si la entrega se adelanta, el plan se ajusta a ella.
    r = client.patch(f"/api/tasks/{task['id']}", json={"due_date": today.isoformat()})
    assert r.json()["planned_date"] == today.isoformat()


def test_agent_can_clear_a_date_without_touching_the_rest(client):
    import asyncio

    from app.agent.tools import ToolExecutor

    run = lambda name, **args: asyncio.run(ToolExecutor(get_calendar_service()).execute(name, args))  # noqa: E731
    tomorrow = (now_local().date() + timedelta(days=1)).isoformat()

    task = run("add_task", title="Matemáticas", planned_date=tomorrow, due_date=tomorrow)["task"]

    # Renombrar no toca las fechas.
    renamed = run("update_task", task_id=task["id"], title="Mates")["task"]
    assert (renamed["planned_date"], renamed["due_date"]) == (tomorrow, tomorrow)

    # "Ponla sin fecha": cadena vacía = quitar solo esa fecha.
    cleared = run("update_task", task_id=task["id"], planned_date="")
    assert cleared["ok"] and cleared["task"]["planned_date"] is None
    assert cleared["task"]["due_date"] == tomorrow

    # Las completadas van aparte y no se mezclan con las pendientes.
    run("complete_task", task_id=task["id"])
    listed = run("list_tasks", include_completed=True)
    assert task["id"] not in [t["id"] for t in listed["pending_tasks"]]
    assert task["id"] in [t["id"] for t in listed["completed_tasks"]]


def test_checkin_flags_deliveries(client):
    today = now_local().date()
    client.post("/api/tasks", json={"title": "Entrega mañana", "due_date": (today + timedelta(days=1)).isoformat()})
    client.post("/api/tasks", json={"title": "Plan de hoy", "planned_date": today.isoformat()})
    client.post("/api/tasks", json={"title": "Algún día"})

    with Session(engine) as session:
        facts = checkin.gather(session, get_calendar_service())

    assert "Entrega mañana" in [t.title for t in facts.due_tomorrow]
    assert "Plan de hoy" in [t.title for t in facts.planned]
    assert "Algún día" in [t.title for t in facts.undated]

    morning = checkin.fallback_text("morning", facts)
    assert "Buenos días" in morning and "no se puede posponer más" in morning
    assert "Algún día" not in morning
    assert "terminado" in checkin.fallback_text("evening", facts)


def test_evening_checkin_celebrates_what_was_done_today(client):
    task = client.post("/api/tasks", json={"title": "Hecha hoy"}).json()
    client.patch(f"/api/tasks/{task['id']}", json={"completed": True})

    with Session(engine) as session:
        facts = checkin.gather(session, get_calendar_service())

    assert "Hecha hoy" in [t.title for t in facts.completed_today]
    assert "Hecha hoy" in checkin.facts_text(facts)
    evening = checkin.fallback_text("evening", facts)
    assert "Hoy has completado:" in evening and "Hecha hoy" in evening
    assert "Hoy has completado" not in checkin.fallback_text("morning", facts)


def test_weekly_summary_keeps_the_big_things(client):
    today = now_local().date()
    tomorrow = (today + timedelta(days=1)).isoformat()

    delivery = client.post("/api/tasks", json={"title": "Práctica de redes", "due_date": today.isoformat()}).json()
    client.patch(f"/api/tasks/{delivery['id']}", json={"completed": True})
    small = client.post("/api/tasks", json={"title": "Comprar folios"}).json()
    client.patch(f"/api/tasks/{small['id']}", json={"completed": True})
    client.post("/api/tasks", json={"title": "Memoria de física", "due_date": tomorrow})
    client.post("/api/tasks", json={"title": "Repasar tema 3", "planned_date": tomorrow})
    client.post("/api/tasks", json={"title": "Algún día"})

    calendar = get_calendar_service()
    midnight = now_local().replace(hour=0, minute=0, second=0, microsecond=0)
    with Session(engine) as session:
        calendar.create_event(session, "Examen de Álgebra", midnight, all_day=True)
        calendar.create_event(session, "Parcial de Química", midnight + timedelta(days=1, hours=10))
        calendar.create_event(session, "Cena con amigos", midnight + timedelta(days=1, hours=21))
        week = checkin.gather_week(session, calendar)

    assert "Examen de Álgebra" in week.exams_done
    assert [e for e in week.exams_next if e.startswith("Parcial de Química (mañana a las 10:00")]
    assert not [e for e in week.exams_done + week.exams_next if "Cena" in e]
    assert "Práctica de redes" in [t.title for t in week.deliveries_done]
    assert week.other_done >= 1 and "Comprar folios" not in [t.title for t in week.deliveries_done]
    assert "Memoria de física" in [t.title for t in week.deliveries_next]
    assert "Repasar tema 3" in [t.title for t in week.tasks_next]

    # Las tareas sueltas completadas solo se cuentan, no se nombran.
    for text in (checkin.week_text(week), checkin.week_fallback(week)):
        assert "Comprar folios" not in text and "Algún día" not in text
        assert "Práctica de redes" in text and "Memoria de física" in text and "Repasar tema 3" in text


def test_sunday_evening_is_the_weekly_summary():
    sunday = date(2026, 10, 25)
    assert checkin.kind_for("evening", sunday) == "weekly"
    assert checkin.kind_for("morning", sunday) == "morning"
    # Entre semana no sale nada por la noche (Marcos recibía demasiados mensajes).
    assert checkin.kind_for("evening", sunday - timedelta(days=1)) is None
    assert checkin.is_exam("EXÁMEN final de mates") and checkin.is_exam("2º parcial")
    assert not checkin.is_exam("Examinar el coche")
