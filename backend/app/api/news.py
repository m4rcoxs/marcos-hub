import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.runtime import get_news_llm
from app.services import news_service
from app.timeutil import now_local

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/news", tags=["news"])


class NewsItemOut(BaseModel):
    title: str
    link: str
    source: str
    category: str
    summary: str
    published: str
    image: str | None = None


class DigestOut(BaseModel):
    date: str | None
    generated_at: str | None
    items: list[NewsItemOut]
    field: list[NewsItemOut]  # Ciberseguridad e IA, aparte
    # Cuántas veces se puede actualizar a mano (None = sin límite que contar)
    # y cuándo vuelve a haber (cuando el cupo de Gemini empieza otra vez).
    refreshes_left: int | None
    refreshes_reset_at: str


def _out() -> dict:
    digest = news_service.load_digest() or {}
    now = now_local()
    return {
        "date": digest.get("date"),
        "generated_at": digest.get("generated_at"),
        "items": digest.get("items", []),
        "field": digest.get("field", []),
        "refreshes_left": news_service.refreshes_left(now),
        "refreshes_reset_at": news_service.refresh_resets_at(now).isoformat(),
    }


@router.get("", response_model=DigestOut)
async def todays_news():
    """El último resumen guardado. Lo normal es que lo haya preparado el cron
    a las 8:30; si no ha pasado (cron caído, o en local, donde no hay cron),
    se prepara aquí mismo la primera vez que se abre la sección."""
    try:
        await news_service.refresh_if_due(get_news_llm())
    except Exception:  # noqa: BLE001  (si falla prepararlo, se enseña el último guardado)
        log.exception("Noticias: error preparando el resumen al abrir la sección")
    return _out()


@router.post("/refresh", response_model=DigestOut)
async def refresh_news():
    """El botón de actualizar de la sección Noticias."""
    try:
        digest = await news_service.refresh_now(get_news_llm())
    except news_service.NoRefreshLeft:
        raise HTTPException(429, "Ya no quedan actualizaciones por hoy") from None
    if digest is None:
        raise HTTPException(503, "No se ha podido leer ningún periódico. Prueba en un rato.")
    return _out()
