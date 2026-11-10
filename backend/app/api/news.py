import logging

from fastapi import APIRouter
from pydantic import BaseModel

from app.runtime import get_news_llm
from app.services import news_service

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/news", tags=["news"])


class NewsItemOut(BaseModel):
    title: str
    link: str
    source: str
    category: str
    summary: str
    published: str


class DigestOut(BaseModel):
    date: str | None
    generated_at: str | None
    items: list[NewsItemOut]
    field: list[NewsItemOut]  # Ciberseguridad e IA, aparte


@router.get("", response_model=DigestOut)
async def todays_news():
    """El último resumen guardado. Lo normal es que lo haya preparado el cron
    a las 8:30; si no ha pasado (cron caído, o en local, donde no hay cron),
    se prepara aquí mismo la primera vez que se abre la sección."""
    try:
        await news_service.refresh_if_due(get_news_llm())
    except Exception:  # noqa: BLE001  (si falla prepararlo, se enseña el último guardado)
        log.exception("Noticias: error preparando el resumen al abrir la sección")
    digest = news_service.load_digest() or {}
    return {
        "date": digest.get("date"),
        "generated_at": digest.get("generated_at"),
        "items": digest.get("items", []),
        "field": digest.get("field", []),
    }
