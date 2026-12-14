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


class ScriptedLLM:
    """Devuelve, por orden, las respuestas indicadas."""

    def __init__(self, replies):
        self.replies = list(replies)
        self.calls = 0

    async def complete(self, messages, tools):
        self.calls += 1
        return self.replies.pop(0)


def _run(llm):
    async def collect():
        return [
            ev
            async for ev in run_agent(
                llm, ToolExecutor(get_calendar_service()), "sys", [{"role": "user", "content": "x"}]
            )
        ]

    return asyncio.run(collect())


ADD_MATES = {
    "content": None,
    "tool_calls": [{"id": "1", "function": {"name": "add_task", "arguments": json.dumps({"title": "Mates vacío"})}}],
}


def test_empty_reply_after_tool_is_asked_again(client):
    llm = ScriptedLLM([ADD_MATES, {"content": ""}, {"content": "He creado la tarea."}])
    events = _run(llm)
    assert events[-1] == {"type": "message", "content": "He creado la tarea."}
    assert llm.calls == 3


def test_empty_reply_twice_still_reports_what_was_done(client):
    """La tarea se creó: no debe parecer un fallo (el usuario la repetiría)."""
    events = _run(ScriptedLLM([ADD_MATES, {"content": None}, {"content": ""}]))
    assert events[-1] == {"type": "message", "content": "Hecho: tarea añadida."}
    titles = [t["title"] for t in client.get("/api/tasks").json()]
    assert titles.count("Mates vacío") == 2  # una por cada test, ninguna duplicada


def test_empty_reply_without_tools_is_an_error(client):
    events = _run(ScriptedLLM([{"content": ""}, {"content": None}]))
    assert events[-1]["type"] == "error" and "ninguna respuesta" in events[-1]["message"]


def test_chat_without_key_explains(client):
    r = client.post("/api/chat", json={"messages": [{"role": "user", "content": "hola"}]})
    line = json.loads(r.text.splitlines()[0])
    assert line["type"] == "error" and "LLM_API_KEY" in line["message"]


def test_what_now_without_ai_says_what_is_due_first(client):
    from datetime import date

    from app.agent.checkin import DayFacts, now_fallback

    assert now_fallback(DayFacts(today=date.today())) == "No tienes nada pendiente: aprovecha para descansar."
    client.post("/api/tasks", json={"title": "Práctica de Redes", "due_date": date.today().isoformat()})
    text = client.post("/api/now").json()["text"]  # la BD la comparten los tests: puede haber algo vencido antes
    assert "se entrega hoy" in text or "ya tenía que estar entregado" in text


def test_replies_are_tidied_for_plain_text():
    """Ejemplos reales de Groq: ni marcas de tiempo, ni negritas, ni fechas técnicas."""
    from app.agent.runner import tidy

    assert tidy("Gasto total en suscripciones al año: 66 €. 2026-10-14T10:42+02:00") == (
        "Gasto total en suscripciones al año: 66 €."
    )
    assert tidy("Tienes pendiente: **Corregir trabajos IA** (entrega 2026‑10‑18).") == (
        "Tienes pendiente: Corregir trabajos IA (entrega 18 de octubre)."
    )
    assert tidy("El partido acabó 3-2 en 2024") == "El partido acabó 3-2 en 2024"


def test_context_dates_read_like_a_person():
    from datetime import date

    from app.agent.prompts import human_day

    today = date(2026, 10, 14)
    assert human_day(today, today) == "hoy"
    assert human_day(date(2026, 10, 15), today) == "mañana"
    assert human_day(date(2026, 10, 18), today) == "domingo 18 de octubre (en 4 días)"
    assert human_day(date(2026, 10, 11), today) == "domingo 11 de octubre (ya pasó, hace 3 días)"
