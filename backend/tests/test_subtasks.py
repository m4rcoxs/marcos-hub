"""Subtareas del Centro de tareas: un nivel, nunca en entregas, y completar
o recuperar va en cadena entre la tarea y sus subtareas."""

from sqlmodel import Session

from app.db import engine
from app.services import task_service


def _ids(client):
    return {t["title"]: t for t in client.get("/api/tasks").json()}


def test_subtasks_rules(client):
    so = client.post("/api/tasks", json={"title": "Sistemas operativos"}).json()
    a = client.post("/api/tasks", json={"title": "Estudiar", "parent_id": so["id"]}).json()
    b = client.post("/api/tasks", json={"title": "Hacer ejercicios", "parent_id": so["id"]}).json()
    assert a["parent_id"] == so["id"]

    # Van en el orden en que se apuntan.
    subs = [t["title"] for t in client.get("/api/tasks").json() if t["parent_id"] == so["id"]]
    assert subs == ["Estudiar", "Hacer ejercicios"]

    # Un solo nivel, y nada de subtareas en entregas.
    assert client.post("/api/tasks", json={"title": "x", "parent_id": a["id"]}).status_code == 400
    entrega = client.post("/api/tasks", json={"title": "Práctica", "due_date": "2099-01-10"}).json()
    assert client.post("/api/tasks", json={"title": "x", "parent_id": entrega["id"]}).status_code == 400
    assert client.patch(f"/api/tasks/{so['id']}", json={"due_date": "2099-01-10"}).status_code == 400
    assert client.post("/api/tasks", json={"title": "x", "parent_id": 99999}).status_code == 404

    # Fuera de la web (IA, check-ins) solo cuentan las tareas principales.
    with Session(engine) as session:
        titles = [t.title for t in task_service.list_tasks(session)]
    assert "Sistemas operativos" in titles and "Estudiar" not in titles

    # Hecha una subtarea, sigue saliendo (tachada) para el "1 de 2".
    client.patch(f"/api/tasks/{a['id']}", json={"completed": True})
    tasks = _ids(client)
    assert tasks["Estudiar"]["archived"] and not tasks["Sistemas operativos"]["archived"]

    # Hecha la última, la tarea queda hecha; recuperar una la recupera.
    client.patch(f"/api/tasks/{b['id']}", json={"completed": True})
    assert "Sistemas operativos" not in _ids(client)
    client.patch(f"/api/tasks/{b['id']}", json={"completed": False})
    tasks = _ids(client)
    assert not tasks["Sistemas operativos"]["archived"] and tasks["Estudiar"]["archived"]


def test_complete_parent_and_undo(client):
    redes = client.post("/api/tasks", json={"title": "Redes"}).json()
    hecha = client.post("/api/tasks", json={"title": "Leer tema 1", "parent_id": redes["id"]}).json()
    client.patch(f"/api/tasks/{hecha['id']}", json={"completed": True})
    client.post("/api/tasks", json={"title": "Estudiar redes", "parent_id": redes["id"]})

    # Completar la tarea completa sus subtareas…
    client.patch(f"/api/tasks/{redes['id']}", json={"completed": True})
    assert not any(t["title"] in ("Redes", "Estudiar redes") for t in client.get("/api/tasks").json())

    # …y deshacerlo recupera solo las que marcó ella.
    client.patch(f"/api/tasks/{redes['id']}", json={"completed": False})
    tasks = _ids(client)
    assert not tasks["Estudiar redes"]["archived"] and tasks["Leer tema 1"]["archived"]


def test_delete_parent_removes_subtasks(client):
    t = client.post("/api/tasks", json={"title": "Anatomía"}).json()
    s = client.post("/api/tasks", json={"title": "Repasar", "parent_id": t["id"]}).json()
    client.delete(f"/api/tasks/{t['id']}")
    assert client.patch(f"/api/tasks/{s['id']}", json={"title": "x"}).status_code == 404

    # Borrar la única subtarea pendiente con las demás hechas: la tarea queda hecha.
    t = client.post("/api/tasks", json={"title": "Física"}).json()
    a = client.post("/api/tasks", json={"title": "A", "parent_id": t["id"]}).json()
    b = client.post("/api/tasks", json={"title": "B", "parent_id": t["id"]}).json()
    client.patch(f"/api/tasks/{a['id']}", json={"completed": True})
    client.delete(f"/api/tasks/{b['id']}")
    assert "Física" not in _ids(client)
