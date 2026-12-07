"""Cliente LLM agnóstico del proveedor.

Gemini, Groq y OpenAI exponen la misma API "chat/completions" con
function calling, así que un único cliente sirve para los tres. Con claves
de varios proveedores se encadenan: si uno falla (cuota agotada, saturado)
se pasa al siguiente. El chat empieza por Groq y las noticias por Gemini.
"""

import asyncio
import logging
import time
from typing import Any, Literal, Protocol

import httpx

from app.config import Settings
from app.services import ai_quota
from app.timeutil import now_local

BASE_URLS = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "groq": "https://api.groq.com/openai/v1",
    "openai": "https://api.openai.com/v1",
}


log = logging.getLogger(__name__)

NAMES = {"gemini": "Gemini", "groq": "Groq", "openai": "OpenAI"}
DEFAULT_MODELS = {"gemini": "gemini-2.5-flash", "groq": "openai/gpt-oss-120b", "openai": "gpt-4o-mini"}
# Orden en que se prueban los proveedores según para qué sea.
ORDER = {"chat": ("groq", "gemini", "openai"), "news": ("gemini", "groq", "openai")}

RETRY_STATUS = {500, 502, 503, 504}
RETRY_DELAYS = (1.5, 4.0)  # segundos antes del 2.º y 3.er intento
# Pasado este tiempo sin respuesta no se prueba el siguiente proveedor.
FALLBACK_DEADLINE = 30.0
_now = time.monotonic  # aparte, para poder simularlo en las pruebas


class LLMError(Exception):
    pass


class LLMClient(Protocol):
    async def complete(self, messages: list[dict], tools: list[dict]) -> dict[str, Any]:
        """Devuelve el mensaje del asistente (puede incluir ``tool_calls``)."""
        ...


class OpenAICompatibleLLM:
    def __init__(self, base_url: str, api_key: str, model: str, provider: str = "") -> None:
        self.provider = provider
        self.model = model
        self._model = model
        self._base_url = base_url
        self._headers = {"Authorization": f"Bearer {api_key}"}
        # Los gpt-oss de Groq "piensan" antes de responder y eso también gasta
        # tokens por minuto: para órdenes cortas basta con pensar poco.
        self._extra = {"reasoning_effort": "low"} if model.startswith("openai/gpt-oss") else {}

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
        payload |= self._extra
        try:
            async with self._client() as client:
                response = await self._post(client, payload)
                # Los picos de demanda del proveedor suelen durar segundos:
                # se reintenta antes de molestar al usuario con el error.
                for delay in RETRY_DELAYS:
                    if response.status_code not in RETRY_STATUS:
                        break
                    await asyncio.sleep(delay)
                    response = await self._post(client, payload)
        except httpx.HTTPError as exc:
            raise LLMError(f"No se pudo contactar con el proveedor de IA: {exc}") from exc
        if response.status_code in RETRY_STATUS:
            raise LLMError(
                "El proveedor de IA está saturado ahora mismo. Prueba otra vez en un minuto."
            )
        if response.status_code == 429:
            # Gemini dice qué cupo se ha acabado: si es el del día, el
            # contador de consultas (botón de actualizar noticias) se pone a 0.
            if self.provider == "gemini" and "PerDay" in response.text:
                await asyncio.to_thread(ai_quota.exhausted, now_local())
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

    async def _post(self, client: httpx.AsyncClient, payload: dict) -> httpx.Response:
        if self.provider == "gemini":  # cada petición gasta del cupo gratis del día
            await asyncio.to_thread(ai_quota.count, now_local())
        return await client.post("/chat/completions", json=payload)


class FallbackLLM:
    """Varios proveedores en cadena: si uno falla se pasa al siguiente, así
    que la cuota gratuita de uno se suma a la del otro."""

    def __init__(self, clients: list[OpenAICompatibleLLM]) -> None:
        self.clients = clients
        self.provider = clients[0].provider
        self.model = clients[0].model

    async def complete(self, messages: list[dict], tools: list[dict]) -> dict[str, Any]:
        error: LLMError | None = None
        started = _now()
        for client in self.clients:
            # Vercel corta cada petición al minuto: si el anterior ya se ha
            # comido medio, no da tiempo a otro y es mejor decir qué ha pasado.
            if error is not None and _now() - started > FALLBACK_DEADLINE:
                break
            try:
                return await client.complete(messages, tools)
            except LLMError as exc:
                error = exc
                log.warning("IA: %s ha fallado (%s); se prueba el siguiente", NAMES[client.provider], exc)
        raise error


def configured_providers(settings: Settings) -> dict[str, tuple[str, str]]:
    """Proveedor → (clave, modelo) de los que tienen clave."""
    found: dict[str, tuple[str, str]] = {}
    if settings.llm_api_key:
        if settings.llm_provider not in BASE_URLS:
            raise ValueError(
                f"LLM_PROVIDER '{settings.llm_provider}' no soportado. Usa: {', '.join(BASE_URLS)}"
            )
        found[settings.llm_provider] = (settings.llm_api_key, settings.llm_model)
    for provider in ("gemini", "groq"):
        key = getattr(settings, f"{provider}_api_key").strip()
        if key:
            model = getattr(settings, f"{provider}_model").strip()
            found[provider] = (key, model or found.get(provider, ("", DEFAULT_MODELS[provider]))[1])
    return found


def build_llm(
    settings: Settings, purpose: Literal["chat", "news"] = "chat"
) -> OpenAICompatibleLLM | FallbackLLM | None:
    providers = configured_providers(settings)
    clients = [
        OpenAICompatibleLLM(BASE_URLS[name], *providers[name], provider=name)
        for name in ORDER[purpose]
        if name in providers
    ]
    if not clients:
        return None
    return clients[0] if len(clients) == 1 else FallbackLLM(clients)
