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
