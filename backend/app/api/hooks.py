"""Entradas que no vienen del navegador: el webhook de Telegram y el cron de
los check-ins. No usan la sesión de la app; cada una trae su propio secreto."""

import asyncio
import hmac
import logging

from fastapi import APIRouter, HTTPException, Request

from app.auth import bearer_ok
from app.config import get_settings
from app.kv import kv_get, kv_set
from app.runtime import get_news_llm, get_telegram
from app.services import news_service
from app.services.calendar_service import get_calendar_service

log = logging.getLogger(__name__)
router = APIRouter(tags=["hooks"])

LAST_UPDATE_KEY = "telegram.last_update_id"


def _is_new(update_id: int) -> bool:
    """Telegram reenvía un mensaje si tardamos en contestar: que no se procese dos veces."""
    last = kv_get(LAST_UPDATE_KEY)
    if last is not None and update_id <= int(last):
        return False
    kv_set(LAST_UPDATE_KEY, str(update_id))
    return True


@router.post("/api/telegram/webhook")
async def telegram_webhook(request: Request):
    settings = get_settings()
    bot = get_telegram()
    if bot is None or not settings.telegram_webhook_secret:
        raise HTTPException(404)
    received = request.headers.get("x-telegram-bot-api-secret-token", "")
    if not hmac.compare_digest(received, settings.telegram_webhook_secret):
        raise HTTPException(403)

    update = await request.json()
    update_id = update.get("update_id")
    if isinstance(update_id, int) and not await asyncio.to_thread(_is_new, update_id):
        return {"ok": True, "duplicate": True}
    try:
        await bot.handle_update(update)
    except Exception:  # noqa: BLE001
        # Se responde 200 igualmente: con un error Telegram reintentaría en bucle.
        log.exception("Telegram: error procesando el webhook")
    return {"ok": True}


@router.api_route("/api/cron/tick", methods=["GET", "POST"])
async def cron_tick(request: Request):
    """Lo llama un programador externo cada pocos minutos. Envía los
    check-ins que toquen (la hora se decide aquí, en hora local)."""
    if not bearer_ok(request, get_settings().cron_secret):
        raise HTTPException(403)
    # De paso se refresca el calendario: así los check-ins y el asistente
    # trabajan con datos recientes aunque nadie haya abierto la web.
    await asyncio.to_thread(get_calendar_service().refresh)
    # Las noticias, a la hora del check-in de la mañana: así están listas al abrir el día.
    try:
        news = await news_service.refresh_if_due(get_news_llm())
    except Exception:  # noqa: BLE001  (el check-in sale aunque fallen las noticias)
        log.exception("Noticias: error preparando el resumen del día")
        news = False
    bot = get_telegram()
    if bot:
        try:
            await bot.ensure_commands()  # menú "/" de Telegram, solo si ha cambiado
            await bot.ensure_updates()  # que lleguen los toques en los botones de hábitos
        except Exception:  # noqa: BLE001  (no debe frenar los check-ins)
            log.exception("Telegram: no se pudo registrar el menú de comandos")
    sent = await bot.run_due_checkins() if bot else []
    return {"ok": True, "sent": sent, "news": news}
