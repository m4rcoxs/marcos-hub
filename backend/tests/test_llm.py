"""El cliente LLM ante un proveedor saturado, sin salir a internet."""

import asyncio

import httpx
import pytest

from app.agent import llm as llm_module
from app.agent.llm import LLMError, OpenAICompatibleLLM

OK = {"choices": [{"message": {"content": "hola"}}]}


def make_llm(monkeypatch, statuses: list[int]) -> tuple[OpenAICompatibleLLM, list[int]]:
    """LLM cuyo proveedor responde, por orden, con los códigos indicados."""
    monkeypatch.setattr(llm_module, "RETRY_DELAYS", (0, 0))
    seen: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        status = statuses[len(seen)]
        seen.append(status)
        return httpx.Response(status, json=OK if status == 200 else {"error": "x"})

    client = OpenAICompatibleLLM("https://ia.test", "clave", "modelo")
    client._client = lambda: httpx.AsyncClient(base_url="https://ia.test", transport=httpx.MockTransport(handler))
    return client, seen


def test_retries_when_provider_is_busy(monkeypatch):
    client, seen = make_llm(monkeypatch, [503, 503, 200])
    reply = asyncio.run(client.complete([{"role": "user", "content": "hola"}], []))
    assert reply["content"] == "hola" and seen == [503, 503, 200]


def test_gives_up_with_a_readable_message(monkeypatch):
    client, seen = make_llm(monkeypatch, [503, 503, 503])
    with pytest.raises(LLMError, match="saturado"):
        asyncio.run(client.complete([], []))
    assert len(seen) == 3


def test_quota_error_is_not_retried(monkeypatch):
    client, seen = make_llm(monkeypatch, [429])
    with pytest.raises(LLMError, match="límite de uso"):
        asyncio.run(client.complete([], []))
    assert seen == [429]


# ── Varios proveedores ──────────────────────────────────────────────
from app.agent.llm import FallbackLLM, build_llm  # noqa: E402
from app.config import Settings  # noqa: E402


class Provider:
    def __init__(self, name: str, fails: bool):
        self.provider, self.model, self.fails, self.calls = name, f"modelo-{name}", fails, 0

    async def complete(self, messages, tools):
        self.calls += 1
        if self.fails:
            raise LLMError("Se ha alcanzado el límite de uso de la IA")
        return {"content": f"responde {self.provider}"}


def test_fallback_passes_to_the_next_provider():
    groq, gemini = Provider("groq", fails=True), Provider("gemini", fails=False)
    reply = asyncio.run(FallbackLLM([groq, gemini]).complete([], []))
    assert reply["content"] == "responde gemini" and groq.calls == gemini.calls == 1

    # Si todos fallan, llega el error del último.
    with pytest.raises(LLMError, match="límite"):
        asyncio.run(FallbackLLM([Provider("groq", True), Provider("gemini", True)]).complete([], []))


def test_chat_starts_with_groq_and_news_with_gemini():
    # La configuración de antes (LLM_* con Gemini) sigue valiendo como clave de Gemini.
    settings = Settings(llm_provider="gemini", llm_api_key="g", llm_model="gemini-x", groq_api_key="q")
    chat, news = build_llm(settings, "chat"), build_llm(settings, "news")
    assert [c.provider for c in chat.clients] == ["groq", "gemini"]
    assert [c.provider for c in news.clients] == ["gemini", "groq"]
    assert chat.model == "openai/gpt-oss-120b" and news.model == "gemini-x"
    # Los gpt-oss de Groq piensan poco para gastar menos tokens.
    assert chat.clients[0]._extra == {"reasoning_effort": "low"} and news.clients[0]._extra == {}

    # Con un solo proveedor no hace falta cadena; sin ninguno, no hay IA.
    only = build_llm(Settings(llm_api_key="", groq_api_key="q", groq_model="llama-3.3-70b-versatile"))
    assert only.provider == "groq" and only.model == "llama-3.3-70b-versatile"
    assert build_llm(Settings(llm_api_key="")) is None
