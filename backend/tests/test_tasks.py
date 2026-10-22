def test_task_color(client):
    task = client.post("/api/tasks", json={"title": "Con color por defecto"}).json()
    assert task["color"] == "orange"

    task = client.post("/api/tasks", json={"title": "Verde", "color": "green"}).json()
    assert task["color"] == "green"

    changed = client.patch(f"/api/tasks/{task['id']}", json={"color": "purple"}).json()
    assert changed["color"] == "purple"

    # El azul es de los eventos de Apple: no se puede elegir.
    assert client.post("/api/tasks", json={"title": "x", "color": "blue"}).status_code == 422
    assert client.patch(f"/api/tasks/{task['id']}", json={"color": "blue"}).status_code == 422


def test_task_lifecycle(client):
    a = client.post("/api/tasks", json={"title": "A"}).json()
    b = client.post("/api/tasks", json={"title": "B"}).json()
    c = client.post("/api/tasks", json={"title": "C"}).json()

    # Las nuevas entran arriba: C, B, A
    titles = [t["title"] for t in client.get("/api/tasks").json()]
    assert titles[:3] == ["C", "B", "A"]

    # Mover A entre C y B → C, A, B
    client.post(f"/api/tasks/{a['id']}/move", json={"prev_id": c["id"], "next_id": b["id"]})
    titles = [t["title"] for t in client.get("/api/tasks").json()]
    assert titles[:3] == ["C", "A", "B"]

    # Completar B lo manda al archivo
    client.patch(f"/api/tasks/{b['id']}", json={"completed": True})
    assert "B" not in [t["title"] for t in client.get("/api/tasks").json()]
    assert "B" in [t["title"] for t in client.get("/api/tasks?archived=true").json()]

    # Restaurar y borrar
    client.patch(f"/api/tasks/{b['id']}", json={"completed": False})
    assert client.delete(f"/api/tasks/{b['id']}").status_code == 204
    assert client.patch(f"/api/tasks/{b['id']}", json={"title": "x"}).status_code == 404


def test_in_progress_column(client):
    """Centro de tareas: "En progreso" es un estado de la tarea pendiente; al
    completarla deja de estarlo, y si se recupera puede volver a él."""
    task = client.post("/api/tasks", json={"title": "Resumen tema 4"}).json()
    assert task["in_progress"] is False

    task = client.patch(f"/api/tasks/{task['id']}", json={"in_progress": True}).json()
    assert task["in_progress"] is True and task["completed_at"] is None

    done = client.patch(f"/api/tasks/{task['id']}", json={"completed": True}).json()
    assert done["archived"] and done["in_progress"] is False

    back = client.patch(f"/api/tasks/{task['id']}", json={"completed": False, "in_progress": True}).json()
    assert not back["archived"] and back["in_progress"] is True
