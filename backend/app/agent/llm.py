"""Cliente LLM agnóstico del proveedor.

Gemini, Groq y OpenAI exponen la misma API "chat/completions" con
function calling, así que un único cliente sirve para los tres: cambiar de
proveedor es cambiar LLM_PROVIDER y LLM_MODEL en .env.
"""

import asyncio
from typing import Any, Protocol

import httpx

from app.config import Settings

BASE_URLS = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "groq": "https://api.groq.com/openai/v1",
    "openai": "https://api.openai.com/v1",
}


RETRY_STATUS = {500, 502, 503, 504}
RETRY_DELAYS = (1.5, 4.0)  # segundos antes del 2.º y 3.er intento


class LLMError(Exception):
    pass


class LLMClient(Protocol):
    async def complete(self, messages: list[dict], tools: list[dict]) -> dict[str, Any]:
        """Devuelve el mensaje del asistente (puede incluir ``tool_calls``)."""
        ...


class OpenAICompatibleLLM:
    def __init__(self, base_url: str, api_key: str, model: str) -> None:
        self._model = model
        self._base_url = base_url
        self._headers = {"Authorization": f"Bearer {api_key}"}

    def _client(self) -> httpx.AsyncClient:
        # Un cliente por llamada: en serverless cada petición puede llegar en
        # un bucle de eventos distinto y un cliente compartido no lo sobrevive.
        return httpx.AsyncClient(
            base_url=self._base_url,
            headers=self._headers,
            # Por debajo del máximo de la función serverless (60 s).
            timeout=httpx.Timeout(30.0, connect=10.0),
        )

    async def complete(self, messages: list[dict], tools: list[dict]) -> dict[str, Any]:
        payload = {"model": self._model, "messages": messages, "temperature": 0.2}
        if tools:  # sin herramientas (p. ej. elegir noticias) no se manda la lista vacía
            payload |= {"tools": tools, "tool_choice": "auto"}
        try:
            async with self._client() as client:
                response = await client.post("/chat/completions", json=payload)
                # Los picos de demanda del proveedor suelen durar segundos:
                # se reintenta antes de molestar al usuario con el error.
                for delay in RETRY_DELAYS:
                    if response.status_code not in RETRY_STATUS:
                        break
                    await asyncio.sleep(delay)
                    response = await client.post("/chat/completions", json=payload)
        except httpx.HTTPError as exc:
            raise LLMError(f"No se pudo contactar con el proveedor de IA: {exc}") from exc
        if response.status_code in RETRY_STATUS:
            raise LLMError(
                "El proveedor de IA está saturado ahora mismo. Prueba otra vez en un minuto."
            )
        if response.status_code == 429:
            raise LLMError(
                "Se ha alcanzado el límite de uso de la IA (cuota del proveedor). "
                "Prueba más tarde o cambia de modelo."
            )
        if response.status_code >= 400:
            raise LLMError(f"El proveedor de IA respondió {response.status_code}: {response.text[:300]}")
        try:
            return response.json()["choices"][0]["message"]
        except (KeyError, IndexError, ValueError) as exc:
            raise LLMError(f"Respuesta inesperada del proveedor: {response.text[:300]}") from exc


def build_llm(settings: Settings) -> OpenAICompatibleLLM | None:
    if not settings.llm_api_key:
        return None
    base_url = BASE_URLS.get(settings.llm_provider)
    if base_url is None:
        raise ValueError(
            f"LLM_PROVIDER '{settings.llm_provider}' no soportado. Usa: {', '.join(BASE_URLS)}"
        )
    return OpenAICompatibleLLM(base_url, settings.llm_api_key, settings.llm_model)
