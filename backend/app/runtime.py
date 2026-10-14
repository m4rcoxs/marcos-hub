"""Objetos compartidos que se crean la primera vez que hacen falta. No
dependen del arranque de la app, así que funcionan igual en un servidor
normal que en una función serverless recién despertada."""

from functools import lru_cache

from app.agent.llm import FallbackLLM, OpenAICompatibleLLM, build_llm
from app.config import get_settings
from app.integrations.telegram import TelegramBot
from app.services.calendar_service import get_calendar_service


@lru_cache
def get_llm() -> OpenAICompatibleLLM | FallbackLLM | None:
    """La IA del chat (web y Telegram): Groq primero si hay clave."""
    return build_llm(get_settings(), "chat")


@lru_cache
def get_news_llm() -> OpenAICompatibleLLM | FallbackLLM | None:
    """La IA de las noticias: Gemini primero si hay clave."""
    return build_llm(get_settings(), "news")


@lru_cache
def get_telegram() -> TelegramBot | None:
    settings = get_settings()
    if not settings.telegram_bot_token:
        return None
    return TelegramBot(settings, get_llm(), get_calendar_service())
