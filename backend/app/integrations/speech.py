"""Notas de voz a texto con Whisper de Groq: gratis y con la misma clave que
el chat (GROQ_API_KEY). Lo usa el bot de Telegram para los audios de Marcos."""

import httpx

from app.agent.llm import BASE_URLS, configured_providers
from app.config import Settings

DEFAULT_MODEL = "whisper-large-v3-turbo"


class SpeechError(Exception):
    pass


async def transcribe(settings: Settings, audio: bytes, filename: str) -> str:
    """El texto del audio ("" si no se oye nada). `filename` dice el formato
    por su extensión (Groq acepta ogg, mp3, m4a, wav, webm…)."""
    key = configured_providers(settings).get("groq", ("", ""))[0]
    if not key:
        raise SpeechError("para entender audios hace falta GROQ_API_KEY en la configuración del servidor")
    model = settings.groq_transcribe_model.strip() or DEFAULT_MODEL
    try:
        # Un cliente por llamada (ver nota en agent/llm.py).
        async with httpx.AsyncClient(
            base_url=BASE_URLS["groq"],
            headers={"Authorization": f"Bearer {key}"},
            timeout=httpx.Timeout(40.0, connect=10.0),
        ) as client:
            response = await client.post(
                "/audio/transcriptions",
                data={"model": model, "language": "es", "response_format": "json"},
                files={"file": (filename, audio)},
            )
    except httpx.HTTPError as exc:
        raise SpeechError(f"Groq no responde ({exc.__class__.__name__})") from None
    if response.status_code != 200:
        try:
            detail = response.json()["error"]["message"]
        except (ValueError, KeyError, TypeError):
            detail = response.text[:200]
        raise SpeechError(f"Groq ha devuelto {response.status_code}: {detail}")
    try:
        return str(response.json().get("text") or "").strip()
    except ValueError:
        raise SpeechError("Groq ha devuelto una respuesta rara") from None
