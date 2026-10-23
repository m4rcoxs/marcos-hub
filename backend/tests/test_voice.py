"""Notas de voz por Telegram: se pasan a texto con Groq y se contestan como
un mensaje escrito. Telegram y Groq son falsos: nada sale a internet."""

import asyncio

import httpx
import pytest

from app.config import Settings
from app.integrations import speech, telegram
from tests.test_telegram import make_bot


class EchoLLM:
    def __init__(self):
        self.seen: list[list[dict]] = []

    async def complete(self, messages, tools):
        self.seen.append(list(messages))
        return {"content": "Apuntado para el viernes."}


def voice(duration: int = 5, chat_id: int = 42) -> dict:
    return {"update_id": 1, "message": {"chat": {"id": chat_id}, "voice": {"file_id": "abc", "duration": duration}}}


@pytest.fixture
def fake_audio(monkeypatch):
    """Descarga y transcripción falsas; devuelve lo que se ha transcrito."""
    heard = {"text": "apúntame entregar la práctica de física el viernes", "files": []}

    async def download(self, voice):
        return b"OggS...", "file_7.ogg"

    async def transcribe(settings, audio, filename):
        heard["files"].append(filename)
        if isinstance(heard["text"], Exception):
            raise heard["text"]
        return heard["text"]

    monkeypatch.setattr(telegram.TelegramBot, "_download", download)
    monkeypatch.setattr(speech, "transcribe", transcribe)
    return heard


def test_voice_note_is_answered_like_a_text(client, fake_audio):
    llm = EchoLLM()
    bot, sent = make_bot(llm)
    asyncio.run(bot.handle_update(voice()))

    # La IA lo recibe como un mensaje suyo, marcado como nota de voz.
    assert llm.seen[0][-1] == {"role": "user", "content": "🎙️ apúntame entregar la práctica de física el viernes"}
    # Y Marcos ve primero lo que se ha entendido.
    assert sent[-1][1] == "🎙️ «apúntame entregar la práctica de física el viernes»\n\nApuntado para el viernes."


def test_voice_note_problems_are_explained(client, fake_audio):
    llm = EchoLLM()
    bot, sent = make_bot(llm)

    asyncio.run(bot.handle_update(voice(duration=telegram.MAX_VOICE_SECONDS + 1)))
    assert "muy largo" in sent[-1][1] and not fake_audio["files"]  # ni se descarga

    fake_audio["text"] = ""
    asyncio.run(bot.handle_update(voice()))
    assert sent[-1][1].startswith("No he entendido nada")

    fake_audio["text"] = speech.SpeechError("Groq ha devuelto 429: límite")
    asyncio.run(bot.handle_update(voice()))
    assert sent[-1][1] == "⚠️ No he podido escuchar el audio (Groq ha devuelto 429: límite). ¿Me lo escribes?"
    assert not llm.seen  # nada de eso llega a la IA

    # De otro chat, ni caso.
    fake_audio["files"].clear()
    asyncio.run(bot.handle_update(voice(chat_id=7)))
    assert not fake_audio["files"]


def test_download_renames_oga_so_groq_accepts_it(client, monkeypatch):
    bot, _ = make_bot(EchoLLM())

    async def fake_call(method, **params):
        assert method == "getFile" and params["file_id"] == "abc"
        return {"file_path": "voice/file_7.oga"}

    bot._call = fake_call
    requested = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        return httpx.Response(200, content=b"OggS...")

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        telegram.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw)
    )
    content, name = asyncio.run(bot._download({"file_id": "abc"}))
    assert (content, name) == (b"OggS...", "file_7.ogg")
    assert requested == ["https://api.telegram.org/file/bottest-token/voice/file_7.oga"]


def test_transcribe_sends_the_audio_to_groq_in_spanish(monkeypatch):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"text": " Hola, qué tal \n"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        speech.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw)
    )
    settings = Settings(groq_api_key="gsk-test", llm_api_key="")
    assert asyncio.run(speech.transcribe(settings, b"OggS...", "nota.ogg")) == "Hola, qué tal"

    request = seen[0]
    body = request.content.decode("latin-1")
    assert str(request.url) == "https://api.groq.com/openai/v1/audio/transcriptions"
    assert request.headers["authorization"] == "Bearer gsk-test"
    assert speech.DEFAULT_MODEL in body and 'name="language"\r\n\r\nes' in body and 'filename="nota.ogg"' in body

    # Sin clave de Groq no se puede.
    with pytest.raises(speech.SpeechError, match="GROQ_API_KEY"):
        asyncio.run(speech.transcribe(Settings(groq_api_key="", llm_api_key=""), b"", "nota.ogg"))
