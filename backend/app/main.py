import asyncio
import logging
from contextlib import asynccontextmanager

import traceback

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import auth
from app.api import (
    aids,
    calendar,
    chat,
    errors,
    events,
    habits,
    hooks,
    news,
    notices,
    preferences,
    projects,
    school,
    subscriptions,
    tasks,
)
from app.auth import require_login
from app.config import get_settings
from app.db import init_db
from app.event_bus import bus
from app.agent.llm import NAMES
from app.runtime import get_llm, get_telegram
from app.services import campus_service, error_service
from app.services.calendar_service import get_calendar_service

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
# httpx registra cada URL a nivel INFO, y la de Telegram lleva el token.
logging.getLogger("httpx").setLevel(logging.WARNING)
# Los avisos y errores del código del HUB se guardan también en la base de
# datos (Ajustes → Errores): Vercel solo los guarda una hora.
logging.getLogger("app").addHandler(error_service.ErrorLogHandler())

# Al importar y no en el arranque: una función serverless puede atender su
# primera petición sin haber pasado por `lifespan`.
init_db()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Tareas en segundo plano. Solo existen con un proceso persistente
    (desarrollo local); en serverless las sustituyen el webhook y el cron."""
    settings = get_settings()
    background: list[asyncio.Task] = []
    if not settings.serverless:
        bus.bind_loop(asyncio.get_running_loop())
        cal = get_calendar_service()
        if cal.provider.remote:
            background.append(asyncio.create_task(cal.run_sync_loop()))
        if settings.telegram_polling:
            background.append(asyncio.create_task(get_telegram().run()))
    try:
        yield
    finally:
        for task in background:
            task.cancel()


app = FastAPI(title="Marcos HUB", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

private = [Depends(require_login)]
app.include_router(auth.router)
app.include_router(hooks.router)  # cada entrada valida su propio secreto
app.include_router(tasks.router, dependencies=private)
app.include_router(calendar.router, dependencies=private)
app.include_router(school.router, dependencies=private)
app.include_router(subscriptions.router, dependencies=private)
app.include_router(habits.router, dependencies=private)
app.include_router(notices.router, dependencies=private)
app.include_router(projects.router, dependencies=private)
app.include_router(aids.router, dependencies=private)
app.include_router(news.router, dependencies=private)
app.include_router(preferences.router, dependencies=private)
app.include_router(chat.router, dependencies=private)
app.include_router(events.router, dependencies=private)
app.include_router(errors.router, dependencies=private)


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    """Un fallo sin capturar (en la web: "el servidor no responde"): se
    guarda con su traza para poder arreglarlo."""
    message = f"{request.method} {request.url.path}: {type(exc).__name__}: {exc}"
    detail = "".join(traceback.format_exception(exc))
    error_service.record("servidor", error_service.area_for_path(request.url.path), "error", message, detail)
    return JSONResponse({"detail": "Error interno del servidor"}, status_code=500)


@app.get("/api/status", dependencies=private)
def status():
    settings = get_settings()
    cal = get_calendar_service()
    bot = get_telegram()
    chat_llm = get_llm()
    clients = getattr(chat_llm, "clients", [chat_llm] if chat_llm else [])
    llm_names = [NAMES[c.provider] for c in clients]
    return {
        # "off" | "needs_chat_id" | "on"
        "telegram": "off" if bot is None else ("on" if bot.chat_id else "needs_chat_id"),
        "telegram_mode": None if bot is None else ("polling" if settings.telegram_polling else "webhook"),
        "telegram_error": bot.last_error if bot else None,
        "checkin_morning": settings.checkin_morning or None,
        "checkin_evening": settings.checkin_evening or None,
        "calendar_source": cal.provider.source,
        "calendar_last_sync": cal.last_sync,
        "calendar_error": cal.last_error,
        # Entregas del Campus Virtual: si está configurado, última lectura y error.
        **campus_service.status(),
        # IA del chat: la principal y las de reserva, por orden.
        "llm_provider": llm_names[0] if llm_names else None,
        "llm_model": chat_llm.model if chat_llm else None,
        "llm_backup": llm_names[1:],
        "timezone": settings.app_timezone,
        "login": bool(settings.app_password),
    }
