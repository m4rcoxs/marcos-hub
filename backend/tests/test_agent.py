"""El agente con un LLM falso: comprueba el bucle de function calling sin
gastar llamadas a ninguna API."""

import asyncio
import json

from app.agent.runner import run_agent
from app.agent.tools import ToolExecutor
from app.services.calendar_service import get_calendar_service


class FakeLLM:
    """Primera vuelta: pide dos herramientas. Segunda: responde texto."""

    def __init__(self):
        self.calls = 0

    async def complete(self, messages, tools):
        self.calls += 1
        if self.calls == 1:
            return {
                "content": None,
                "tool_calls": [
                    {
                        "id": "1",
                        "function": {
                            "name": "add_task",
                            "arguments": json.dumps({"title": "Comprar cartón pluma"}),
                        },
                    },
                    {
                        "id": "2",
                        "function": {
                            "name": "create_event",
                            "arguments": json.dumps(
                                {
                                    "title": "Reunión equipo universidad",
                                    "start": "2026-10-12T10:00:00+02:00",
                                }
                            ),
                        },
                    },
                ],
            }
        # La IA ve los resultados de las herramientas
        tool_results = [json.loads(m["content"]) for m in messages if m["role"] == "tool"]
        assert all(r["ok"] for r in tool_results), tool_results
        return {"content": "Hecho."}


def test_agent_executes_tools(client):
    async def collect():
        out = []
        async for ev in run_agent(
            FakeLLM(), ToolExecutor(get_calendar_service()), "sys", [{"role": "user", "content": "x"}]
        ):
            out.append(ev)
        return out

    events = asyncio.run(collect())
    assert [e["type"] for e in events] == ["tool", "tool", "message"]
    assert all(e["ok"] for e in events if e["type"] == "tool")

    titles = [t["title"] for t in client.get("/api/tasks").json()]
    assert "Comprar cartón pluma" in titles

    evs = client.get(
        "/api/calendar/events",
        params={"start": "2026-10-12T00:00:00+02:00", "end": "2026-10-13T00:00:00+02:00"},
    ).json()
    meeting = next(e for e in evs if e["title"] == "Reunión equipo universidad")
    assert meeting["start"].startswith("2026-10-12T10:00:00")
    assert meeting["end"].startswith("2026-10-12T11:00:00")  # 1 h por defecto


def test_chat_without_key_explains(client):
    r = client.post("/api/chat", json={"messages": [{"role": "user", "content": "hola"}]})
    line = json.loads(r.text.splitlines()[0])
    assert line["type"] == "error" and "LLM_API_KEY" in line["message"]
