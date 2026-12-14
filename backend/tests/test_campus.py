"""Entregas del Campus Virtual (Moodle): qué eventos cuentan, que no se
dupliquen, que lo que hace Marcos no se pise y que la clave no se filtre."""

import json
from datetime import date

import httpx
import pytest
from sqlmodel import Session

from app.config import get_settings
from app.db import engine
from app.kv import kv_get, kv_set
from app.models import Task
from app.services import campus_service, task_service
from app.services.campus_service import SEEN_KEY, STATE_KEY, deadline_title, parse, sync

URL = "https://campusvirtual.uma.es/calendar/export_execute.php?userid=1&authtoken=secreto123"


def ics(*events: tuple[str, str, str]) -> bytes:
    """Un calendario como el que exporta Moodle: (uid, título, DTSTART)."""
    body = "".join(
        f"BEGIN:VEVENT\r\nUID:{uid}\r\nSUMMARY:{summary}\r\nDTSTAMP:20261201T100000Z\r\n"
        f"DTSTART:{start}\r\nDTEND:{start}\r\nCATEGORIES:Redes de Computadores\r\nEND:VEVENT\r\n"
        for uid, summary, start in events
    )
    return f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Moodle//NONSGML//ES\r\n{body}END:VCALENDAR\r\n".encode()


@pytest.fixture(autouse=True)
def clean():
    kv_set(SEEN_KEY, "")
    kv_set(STATE_KEY, "")
    yield
    get_settings().campus_ical_url = ""


@pytest.mark.parametrize(
    ("summary", "title"),
    [
        ("Práctica 2 vence", "Práctica 2"),
        ("Cuestionario tema 3 se cierra", "Cuestionario tema 3"),
        ("Cuestionario tema 3 cierra", "Cuestionario tema 3"),
        ("Vencimiento de Memoria final", "Memoria final"),
        ("Fecha límite: Informe de laboratorio", "Informe de laboratorio"),
        ("'Lab 1' is due", "Lab 1"),
        ("Quiz 4 closes", "Quiz 4"),
        ("Cuestionario tema 3 se abre", None),
        ("Quiz 4 opens", None),
        ("Clase de repaso", None),
        ("Práctica de plataforma", None),  # "forma" no es "termina": no basta con el final
    ],
)
def test_deadline_title(summary, title):
    assert deadline_title(summary) == title


def test_parse_dates_course_and_midnight():
    events = parse(
        ics(
            ("1@campus", "Práctica 2 vence", "20261214T225900Z"),  # 23:59 en Madrid
            ("2@campus", "Memoria vence", "20261215T230000Z"),  # 00:00 del 16: es la noche del 15
            ("3@campus", "Tutoría grupal", "20261215T100000Z"),
        )
    )
    assert [(e.uid, e.title, e.due) for e in events] == [
        ("1@campus", "Práctica 2", date(2026, 12, 14)),
        ("2@campus", "Memoria", date(2026, 12, 15)),
    ]
    assert events[0].notes == "Campus Virtual · Redes de Computadores"
    assert [e.time for e in events] == ["23:59", "23:59"]


def test_sync_creates_once_and_respects_marcos():
    today = date(2026, 12, 7)
    feed = parse(
        ics(
            ("a@campus", "Práctica 2 vence", "20261214T225900Z"),
            ("b@campus", "Test 1 se cierra", "20261210T120000Z"),
            ("old@campus", "Práctica 1 vence", "20261201T225900Z"),  # ya pasada: no se crea
        )
    )
    with Session(engine) as session:
        assert sync(session, feed, today) == (2, 0)
        # Otra lectura igual no duplica nada.
        assert sync(session, feed, today) == (0, 0)
        seen = json.loads(kv_get(SEEN_KEY))
        a = session.get(Task, seen["a@campus"]["task"])
        b = session.get(Task, seen["b@campus"]["task"])
        assert (a.title, a.due_date, a.due_time) == ("Práctica 2", date(2026, 12, 14), "23:59")
        assert b.due_time == "13:00"
        assert seen["old@campus"]["task"] is None

        # Marcos borra una y completa la otra: ninguna vuelve.
        task_service.delete_task(session, b.id)
        task_service.complete_task(session, a.id)
        assert sync(session, feed, today) == (0, 0)

        # Si el profesor cambia la fecha de una completada, no se toca.
        moved = parse(ics(("a@campus", "Práctica 2 vence", "20261217T225900Z")))
        assert sync(session, moved, today) == (0, 0)
        session.refresh(a)
        assert a.due_date == date(2026, 12, 14)


def test_sync_moves_when_campus_changes_date_but_not_manual_moves():
    today = date(2026, 12, 7)
    with Session(engine) as session:
        sync(session, parse(ics(("c@campus", "Entrega 3 vence", "20261220T225900Z"))), today)
        task = session.get(Task, json.loads(kv_get(SEEN_KEY))["c@campus"]["task"])

        # Marcos la cambia a mano: el campus no ha cambiado, se respeta.
        task_service.update_task(session, task.id, due_date=date(2026, 12, 19))
        sync(session, parse(ics(("c@campus", "Entrega 3 vence", "20261220T225900Z"))), today)
        session.refresh(task)
        assert task.due_date == date(2026, 12, 19)

        # El profesor la retrasa: se mueve.
        assert sync(session, parse(ics(("c@campus", "Entrega 3 vence", "20261222T225900Z"))), today) == (0, 1)
        session.refresh(task)
        assert task.due_date == date(2026, 12, 22)


def test_refresh_throttles_and_hides_the_key(monkeypatch, client):
    get_settings().campus_ical_url = URL
    calls = []

    def fake_get(url, **kwargs):
        calls.append(url)
        return httpx.Response(200, content=ics(("z@campus", "Práctica 9 vence", "20991214T225900Z")),
                              request=httpx.Request("GET", url))

    monkeypatch.setattr(campus_service.httpx, "get", fake_get)
    status = campus_service.refresh()
    assert status["campus"] and status["campus_last_sync"] and status["campus_error"] is None
    campus_service.refresh()  # menos de 3 horas después: no vuelve a leer
    assert len(calls) == 1
    assert any(t["title"] == "Práctica 9" for t in client.get("/api/tasks").json())

    # Un error no enseña el enlace (lleva la clave).
    def broken(url, **kwargs):
        raise httpx.ConnectError(f"fallo conectando a {url}")

    monkeypatch.setattr(campus_service.httpx, "get", broken)
    status = client.post("/api/calendar/campus").json()
    assert status["campus_error"] == "No se pudo conectar con el campus"
    assert "secreto123" not in json.dumps(client.get("/api/status").json())
    assert "secreto123" not in json.dumps(client.get("/api/errors").json())


def test_without_url_nothing_happens(monkeypatch):
    monkeypatch.setattr(campus_service.httpx, "get", lambda *a, **k: pytest.fail("no debe leer nada"))
    assert campus_service.refresh(force=True)["campus"] is False


def test_sync_adds_time_to_old_entregas():
    """Las creadas antes de guardar la hora la llevaban en las notas."""
    today = date(2026, 12, 7)
    with Session(engine) as session:
        old = task_service.create_task(
            session, "Práctica 2", notes="Campus Virtual · Redes · Hasta las 23:59", due_date=date(2026, 12, 14)
        )
        kv_set(SEEN_KEY, json.dumps({"a@campus": {"task": old.id, "due": "2026-12-14"}}))
        sync(session, parse(ics(("a@campus", "Práctica 2 vence", "20261214T225900Z"))), today)
        session.refresh(old)
        assert (old.due_time, old.notes) == ("23:59", "Campus Virtual · Redes")
