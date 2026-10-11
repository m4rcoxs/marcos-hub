"""Reglas de planificación y contenido de los check-ins (sin Telegram ni IA)."""

from datetime import timedelta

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


def test_checkin_flags_deliveries(client):
    today = now_local().date()
    client.post("/api/tasks", json={"title": "Entrega mañana", "due_date": (today + timedelta(days=1)).isoformat()})
    client.post("/api/tasks", json={"title": "Plan de hoy", "planned_date": today.isoformat()})
    client.post("/api/tasks", json={"title": "Algún día"})

    with Session(engine) as session:
        facts = checkin.gather(session, get_calendar_service())

    assert "Entrega mañana" in [t.title for t in facts.due_tomorrow]
    assert "Plan de hoy" in [t.title for t in facts.planned]
    assert facts.undated >= 1

    morning = checkin.fallback_text("morning", facts)
    assert "dormido" in morning and "no se puede posponer más" in morning
    assert "Algún día" not in morning
    assert "terminado" in checkin.fallback_text("evening", facts)
