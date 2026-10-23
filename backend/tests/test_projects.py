"""Proyectos: la ficha de cada uno, sus enlaces y que no lo vea el asistente."""


def _empty(client):
    """La BD de pruebas es compartida: cada test parte sin proyectos."""
    for p in client.get("/api/projects").json():
        client.delete(f"/api/projects/{p['id']}")


def test_create_edit_and_delete(client):
    _empty(client)
    project = client.post("/api/projects", json={"name": " Web del club "}).json()
    assert project["name"] == "Web del club"
    assert (project["status"], project["progress"], project["url"], project["items"]) == ("active", 0, "", [])

    pid = project["id"]
    project = client.patch(
        f"/api/projects/{pid}",
        json={"progress": 65, "status": "paused", "color": "green", "url": "club.example.com", "description": "Rehacerla"},
    ).json()
    assert project["progress"] == 65 and project["status"] == "paused" and project["color"] == "green"
    # Sin https:// se le pone, para que el enlace se abra.
    assert project["url"] == "https://club.example.com"

    assert client.patch(f"/api/projects/{pid}", json={"progress": 101}).status_code == 422
    assert client.patch(f"/api/projects/{pid}", json={"status": "archivado"}).status_code == 422
    assert client.patch(f"/api/projects/{pid}", json={"color": "blue"}).status_code == 422
    # Además de los cinco de siempre, un color elegido a mano.
    assert client.patch(f"/api/projects/{pid}", json={"color": "#1A2b3C"}).json()["color"] == "#1A2b3C"
    for bad in ("#12345", "#gggggg", "red", "#1234567"):
        assert client.patch(f"/api/projects/{pid}", json={"color": bad}).status_code == 422

    assert [p["id"] for p in client.get("/api/projects").json()] == [pid]
    assert client.delete(f"/api/projects/{pid}").status_code == 204
    assert client.delete(f"/api/projects/{pid}").status_code == 404
    assert client.get("/api/projects").json() == []


def test_items_keep_their_order_and_links_are_safe(client):
    _empty(client)
    pid = client.post("/api/projects", json={"name": "App"}).json()["id"]
    items = [
        {"id": "a", "kind": "link", "label": "Repositorio", "value": "github.com/marcos/app"},
        {"id": "b", "kind": "email", "label": "Cliente", "value": " ana@example.com "},
        {"id": "c", "kind": "phone", "label": "", "value": "+34 600 000 000"},
        {"id": "d", "kind": "text", "label": "Usuario", "value": "marcos_dev"},
    ]
    saved = client.patch(f"/api/projects/{pid}", json={"items": items}).json()["items"]
    assert [i["id"] for i in saved] == ["a", "b", "c", "d"]
    assert saved[0]["value"] == "https://github.com/marcos/app"
    assert saved[1]["value"] == "ana@example.com"

    # Un enlace nunca puede ejecutar código en la web.
    for bad in ("javascript:alert(1)", "javascript://x%0Aalert(1)", "ftp://x.com"):
        assert client.patch(f"/api/projects/{pid}", json={"url": bad}).status_code == 422
        evil = [{"kind": "link", "value": bad}]
        assert client.patch(f"/api/projects/{pid}", json={"items": evil}).status_code == 422
    assert client.patch(f"/api/projects/{pid}", json={"items": [{"kind": "fax", "value": "1"}]}).status_code == 422


def test_assistant_does_not_see_projects(client):
    _empty(client)
    client.post("/api/projects", json={"name": "Proyecto secreto"})
    from sqlmodel import Session

    from app.agent.prompts import build_system_prompt
    from app.agent.tools import TOOL_SCHEMAS
    from app.db import engine
    from app.services.calendar_service import get_calendar_service

    with Session(engine) as session:
        assert "Proyecto secreto" not in build_system_prompt(session, get_calendar_service())
    assert not [t for t in TOOL_SCHEMAS if "project" in t["function"]["name"]]
