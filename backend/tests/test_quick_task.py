import asyncio
import json
from datetime import date

from app.services import quick_task

TODAY = date(2026, 12, 14)  # lunes


class ReplyLLM:
    def __init__(self, reply: str):
        self.reply = reply
        self.prompts: list[str] = []

    async def complete(self, messages, tools):
        self.prompts.append(messages[-1]["content"])
        return {"content": self.reply}


def _understand(reply: str, text: str = "texto") -> dict:
    return asyncio.run(quick_task.understand(ReplyLLM(reply), text, TODAY))


def test_delivery_with_time():
    reply = '```json\n{"title": "Entregar práctica de Redes", "due_date": "2026-12-21", "due_time": "23:59", "planned_date": "2026-12-20"}\n```'
    assert _understand(reply) == {
        "title": "Entregar práctica de Redes",
        "due_date": date(2026, 12, 21),
        "due_time": "23:59",
        "planned_date": None,  # una entrega no lleva día de hacerla
    }


def test_planned_task_and_nonsense_is_dropped():
    reply = json.dumps({"title": "Repasar tema 3", "due_date": None, "due_time": "25:99", "planned_date": "2026-12-17"})
    assert _understand(reply) == {"title": "Repasar tema 3", "due_date": None, "due_time": None, "planned_date": date(2026, 12, 17)}
    # Fechas pasadas o inventadas se quedan fuera; sin título, el texto tal cual.
    reply = json.dumps({"title": "", "due_date": "2026-12-01", "planned_date": "ayer"})
    assert _understand(reply, "algo el martes") == {"title": "algo el martes", "due_date": None, "due_time": None, "planned_date": None}
    assert _understand("no sé")["title"] == "texto"


def test_without_ai_it_is_added_as_written(client):
    task = client.post("/api/tasks/quick", json={"text": "  comprar folios el viernes "}).json()
    assert (task["title"], task["due_date"], task["planned_date"]) == ("comprar folios el viernes", None, None)
    client.delete(f"/api/tasks/{task['id']}")


def test_endpoint_creates_the_delivery(client, monkeypatch):
    reply = json.dumps({"title": "Entregar memoria", "due_date": "2099-01-05", "due_time": "14:00"})
    monkeypatch.setattr("app.api.tasks.get_llm", lambda: ReplyLLM(reply))
    task = client.post("/api/tasks/quick", json={"text": "entregar memoria el 5 de enero a las 14:00"}).json()
    assert (task["title"], task["due_date"], task["due_time"]) == ("Entregar memoria", "2099-01-05", "14:00")
    client.delete(f"/api/tasks/{task['id']}")
