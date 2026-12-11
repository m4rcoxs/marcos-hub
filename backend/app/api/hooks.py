"""Entradas que no vienen del navegador: el webhook de Telegram, el cron de
los check-ins y los pasos que manda el atajo del iPhone. No usan la sesión de
la app; cada una trae su propio secreto."""

import asyncio
import hmac
import logging
import time
from datetime import date

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.auth import bearer_ok
from app.config import get_settings
from app.db import engine
from app.kv import kv_get, kv_set
from app.agent import checkin
from app.integrations.telegram import prune_log
from app.runtime import get_llm, get_news_llm, get_telegram
from app.services import aid_service, campus_service, habit_service, news_service
from app.services.habit_service import HabitRuleError
from app.services.calendar_service import get_calendar_service

log = logging.getLogger(__name__)
router = APIRouter(tags=["hooks"])

LAST_UPDATE_KEY = "telegram.last_update_id"
AIDS_BUDGET = 25.0  # segundos de la pasada del cron hasta los que las ayudas pueden empezar algo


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
    started = time.monotonic()
    # De paso se refresca el calendario: así los check-ins y el asistente
    # trabajan con datos recientes aunque nadie haya abierto la web.
    await asyncio.to_thread(get_calendar_service().refresh)
    # Las entregas del Campus Virtual (cada pocas horas; nunca falla aquí).
    await asyncio.to_thread(campus_service.refresh)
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
    # El plan de la mañana y el resumen del domingo: al panel de avisos y al móvil
    # (por Telegram solo si ningún dispositivo ha activado los avisos).
    sent = await checkin.run_due(get_llm(), get_calendar_service(), telegram=bot)
    if sent and bot:
        await asyncio.to_thread(prune_log)
    # Ayudas: convocatorias nuevas y la revisión semanal de una página. Lo
    # último y sin prisa: si lo de antes ha tardado (las noticias de la
    # mañana), se deja para la próxima pasada; Vercel corta al minuto.
    aids = None
    budget = AIDS_BUDGET - (time.monotonic() - started)
    if not news and budget > 5:
        try:
            aids = await aid_service.tick(get_news_llm(), budget)
        except Exception:  # noqa: BLE001
            log.exception("Ayudas: error en la revisión")
    return {"ok": True, "sent": sent, "news": news, "aids": aids}


class StepsIn(BaseModel):
    # Atajos manda los números con decimales ("8432,0") o como texto: se aceptan y se redondean.
    steps: float = Field(ge=0, le=500_000)
    day: date | None = None  # sin él, hoy (hora de España)


@router.post("/api/health/steps")
def health_steps(body: StepsIn, request: Request):
    """Los pasos del día desde la app Salud del iPhone (un atajo que Marcos
    tiene programado cada noche). Con 10.000 o más, marca el hábito de pasos."""
    secret = get_settings().health_secret
    if not secret:
        raise HTTPException(404)
    if not bearer_ok(request, secret):
        raise HTTPException(403)
    with Session(engine) as session:
        try:
            return habit_service.record_steps(session, body.day or habit_service.today(), round(body.steps))
        except HabitRuleError as exc:
            raise HTTPException(400, str(exc)) from exc
