"""El bot con Telegram y LLM falsos: no sale nada a internet."""

import asyncio
import json

from app.config import Settings
from app.integrations.telegram import TelegramBot
from app.services.calendar_service import get_calendar_service


class FakeLLM:
    """Completa la tarea que se le pida y luego contesta."""

    def __init__(self, task_id: int):
        self.task_id = task_id
        self.calls = 0
        self.seen: list[list[dict]] = []

    async def complete(self, messages, tools):
        self.calls += 1
        self.seen.append(list(messages))  # copia: el agente sigue añadiendo a la lista
        if self.calls == 1:
            return {
                "content": None,
                "tool_calls": [
                    {
                        "id": "1",
                        "function": {
                            "name": "complete_task",
                            "arguments": json.dumps({"task_id": self.task_id}),
                        },
                    }
                ],
            }
        return {"content": "Hecho, tachada."}


def make_bot(llm=None, chat_id="42"):
    settings = Settings(telegram_bot_token="test-token", telegram_chat_id=chat_id)
    bot = TelegramBot(settings, llm, get_calendar_service())
    sent: list[tuple[str, str]] = []

    async def fake_call(method, **params):
        if method == "sendMessage":
            sent.append((str(params["chat_id"]), params["text"]))
        return {}

    bot._call = fake_call
    return bot, sent


def update(text: str, chat_id: int = 42) -> dict:
    return {"update_id": 1, "message": {"text": text, "chat": {"id": chat_id}}}


def test_reveals_chat_id_until_configured(client):
    bot, sent = make_bot(chat_id="")
    asyncio.run(bot.handle_update(update("hola", chat_id=777)))
    assert sent[0][0] == "777" and "TELEGRAM_CHAT_ID=777" in sent[0][1]


def test_ignores_other_chats(client):
    bot, sent = make_bot()
    asyncio.run(bot.handle_update(update("borra todo", chat_id=999)))
    assert sent == []


def test_checkin_without_llm_uses_fallback(client):
    bot, sent = make_bot()
    asyncio.run(bot.handle_update(update("/hoy")))
    assert sent[0][0] == "42" and "dormido" in sent[0][1]


def test_unanswered_messages_do_not_break_the_history(client):
    """Mensajes que se quedaron sin respuesta (IA caída o sin configurar) no
    deben dejar dos turnos seguidos del usuario: algunos proveedores lo rechazan."""
    from app.integrations.telegram import _log_add, _log_recent

    for text in ("primero sin respuesta", "segundo sin respuesta"):
        _log_add("user", text)
    _log_add("assistant", "respuesta")
    _log_add("user", "y otra pregunta")

    roles = [m["role"] for m in _log_recent()]
    assert roles[0] == "user"
    assert all(a != b for a, b in zip(roles, roles[1:]))


def test_agent_failure_is_explained_not_logged(client):
    from app.integrations.telegram import _log_recent

    class BrokenLLM:
        async def complete(self, messages, tools):
            from app.agent.llm import LLMError

            raise LLMError("El proveedor de IA está saturado ahora mismo.")

    bot, sent = make_bot(BrokenLLM())
    asyncio.run(bot.handle_update(update("hola")))
    assert "saturado" in sent[-1][1]
    last = _log_recent()[-1]
    assert last["role"] == "user" and last["content"].endswith("hola")


def test_conversation_runs_tools_and_remembers(client):
    task = client.post("/api/tasks", json={"title": "Estudiar física"}).json()
    llm = FakeLLM(task["id"])
    bot, sent = make_bot(llm)

    asyncio.run(bot.handle_update(update("ya he estudiado física")))

    assert sent[-1] == ("42", "Hecho, tachada.")
    assert task["id"] not in [t["id"] for t in client.get("/api/tasks").json()]
    # El agente recibió el mensaje dentro del prompt de Telegram.
    first = llm.seen[0]
    assert "Telegram" in first[0]["content"]
    # (los tests comparten BD: puede venir fundido con mensajes previos sin respuesta)
    assert first[-1]["role"] == "user" and first[-1]["content"].endswith("ya he estudiado física")
