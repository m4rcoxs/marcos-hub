"""Noticias del día: cada mañana, a la hora del check-in, se leen los RSS de
varios medios, la IA elige las más relevantes de las últimas 24 horas y les
escribe un resumen, y el resultado se guarda para la web y para Telegram.

Titular, enlace y medio salen siempre del propio periódico; la IA solo
elige y resume. Sin IA (o si falla) se eligen las más recientes de cada
tema con su entradilla, así que el resumen del día sale igualmente.
"""

import asyncio
import html
import json
import logging
import re
import xml.etree.ElementTree as ET
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

import httpx

from app.agent.llm import LLMClient, LLMError
from app.config import get_settings
from app.kv import kv_get, kv_set
from app.timeutil import now_local

log = logging.getLogger(__name__)

CATEGORIES = ("España", "Economía", "Tecnología", "Deportes")

# (medio, tema, RSS). Todos publican fecha y entradilla en cada noticia.
FEEDS = (
    ("El País", "España", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada"),
    ("El Mundo", "España", "https://e00-elmundo.uecdn.es/elmundo/rss/portada.xml"),
    ("Europa Press", "España", "https://www.europapress.es/rss/rss.aspx"),
    ("El País", "Economía", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/economia/portada"),
    ("Expansión", "Economía", "https://e00-expansion.uecdn.es/rss/portada.xml"),
    ("Xataka", "Tecnología", "https://www.xataka.com/feedburner.xml"),
    ("El País", "Tecnología", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/tecnologia/portada"),
    ("Marca", "Deportes", "https://e00-marca.uecdn.es/rss/portada.xml"),
    ("El País", "Deportes", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/deportes/portada"),
)

# Secciones que no interesan aunque salgan en la portada (Quadern = El País en catalán).
SKIP_LINKS = ("elpais.com/quadern/",)

HOW_MANY = 6
WINDOW = timedelta(hours=24)
PER_FEED = 6  # las más recientes de cada medio: con unas 50 la IA tiene de sobra para elegir 6
FEED_TIMEOUT = 8.0  # segundos; todos los medios se leen a la vez
RETRY_AFTER = timedelta(minutes=10)  # si no se pudo, no se reintenta antes

DIGEST_KEY = "news.digest"
ATTEMPT_KEY = "news.last_attempt"


@dataclass
class Article:
    title: str
    link: str
    source: str
    category: str
    summary: str
    published: datetime  # con zona


# ── Lectura de los RSS ──────────────────────────────────────────────
def _clean(text: str | None) -> str:
    """Quita etiquetas HTML y entidades (algunos medios las escapan dos veces)."""
    text = html.unescape(html.unescape(text or ""))
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _short(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[:limit].rsplit(" ", 1)[0].rstrip(",.;:") + "…"


def parse_feed(xml: bytes, source: str, category: str) -> list[Article]:
    articles = []
    for item in ET.fromstring(xml).iter("item"):
        title = _clean(item.findtext("title"))
        link = (item.findtext("link") or "").strip()
        try:
            published = parsedate_to_datetime(item.findtext("pubDate") or "")
        except (TypeError, ValueError):
            continue
        if not title or not link.startswith("http") or any(skip in link for skip in SKIP_LINKS):
            continue
        if published.tzinfo is None:
            published = published.replace(tzinfo=timezone.utc)
        # Algunos medios cierran la entradilla con un "Leer" que lleva al artículo.
        summary = _short(re.sub(r"\s*Leer\s*$", "", _clean(item.findtext("description"))), 300)
        articles.append(Article(title, link, source, category, summary, published))
    return articles


async def _fetch(client: httpx.AsyncClient, source: str, category: str, url: str) -> list[Article]:
    try:
        response = await client.get(url)
        response.raise_for_status()
        return parse_feed(response.content, source, category)
    except (httpx.HTTPError, ET.ParseError) as exc:
        log.warning("Noticias: no se pudo leer %s (%s): %s", source, category, exc)
        return []


async def fetch_articles() -> list[Article]:
    """Las noticias de las últimas 24 horas de todos los medios, sin repetir enlace."""
    async with httpx.AsyncClient(
        timeout=FEED_TIMEOUT, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (MarcosHub)"}
    ) as client:
        results = await asyncio.gather(*(_fetch(client, *feed) for feed in FEEDS))
    since = datetime.now(timezone.utc) - WINDOW
    seen: set[str] = set()
    articles = []
    for feed_articles in results:
        recent = sorted((a for a in feed_articles if a.published >= since), key=lambda a: a.published, reverse=True)
        for article in recent[:PER_FEED]:
            if article.link not in seen:
                seen.add(article.link)
                articles.append(article)
    return articles


# ── Selección ───────────────────────────────────────────────────────
PROMPT = """Eres el editor de un resumen de noticias para Marcos, que vive en España. \
Abajo tienes noticias de las últimas 24 horas, numeradas, con su tema, medio, titular y entradilla.

Elige las {n} más relevantes e importantes del día:
- Al menos una de cada tema: España, Economía, Tecnología y Deportes.
- Si la misma noticia aparece en varios medios, elige solo una.
- Evita artículos de opinión, contenido patrocinado, horóscopos, ofertas, directos genéricos y noticias que no estén en castellano.
- Para cada una escribe un resumen rápido en español: una o dos frases, máximo 200 caracteres, \
usando SOLO lo que dicen el titular y la entradilla (no inventes datos).

Responde únicamente con JSON, sin texto alrededor, con esta forma:
{{"noticias": [{{"id": 3, "tema": "Economía", "resumen": "..."}}]}}

Noticias:
{articles}"""


def _prompt(articles: list[Article]) -> str:
    lines = [
        f"[{i}] ({a.category} · {a.source}) {a.title} — {_short(a.summary, 110)}" for i, a in enumerate(articles)
    ]
    return PROMPT.format(n=HOW_MANY, articles="\n".join(lines))


def _parse_choice(text: str, articles: list[Article]) -> list[Article]:
    """Las noticias que ha elegido la IA, con su resumen. Lo que no cuadre se descarta."""
    match = re.search(r"\{.*\}", text or "", re.DOTALL)
    if not match:
        return []
    try:
        chosen = json.loads(match.group(0)).get("noticias", [])
    except (ValueError, AttributeError):
        return []
    picked: list[Article] = []
    for entry in chosen if isinstance(chosen, list) else []:
        if not isinstance(entry, dict):
            continue
        index = entry.get("id")
        if not isinstance(index, int) or not 0 <= index < len(articles):
            continue
        article = articles[index]
        if any(p.link == article.link for p in picked):
            continue
        category = entry.get("tema") if entry.get("tema") in CATEGORIES else article.category
        summary = _short(_clean(str(entry.get("resumen") or "")), 260) or _short(article.summary, 200)
        picked.append(Article(article.title, article.link, article.source, category, summary, article.published))
    return picked[:HOW_MANY]


def pick_without_ai(articles: list[Article]) -> list[Article]:
    """Las más recientes, repartidas entre los temas, con su entradilla."""
    by_category = {
        c: sorted((a for a in articles if a.category == c), key=lambda a: a.published, reverse=True)
        for c in CATEGORIES
    }
    picked: list[Article] = []
    while len(picked) < HOW_MANY and any(by_category.values()):
        for category in CATEGORIES:
            if by_category[category] and len(picked) < HOW_MANY:
                article = by_category[category].pop(0)
                picked.append(
                    Article(article.title, article.link, article.source, category, _short(article.summary, 200),
                            article.published)
                )
    return picked


async def choose(articles: list[Article], llm: LLMClient | None) -> tuple[list[Article], bool]:
    """(noticias elegidas, si las ha elegido la IA)."""
    if llm is not None:
        try:
            message = await llm.complete([{"role": "user", "content": _prompt(articles)}], [])
            picked = _parse_choice(message.get("content") or "", articles)
            if len(picked) >= 3:
                return _sorted(picked), True
            log.warning("Noticias: la IA no devolvió una selección válida; se usan las más recientes")
        except LLMError as exc:
            log.warning("Noticias: falló la IA (%s); se usan las más recientes", exc)
    return _sorted(pick_without_ai(articles)), False


def _sorted(articles: list[Article]) -> list[Article]:
    """Agrupadas por tema, en el orden de siempre."""
    return sorted(articles, key=lambda a: CATEGORIES.index(a.category))


# ── Resumen del día ─────────────────────────────────────────────────
def load_digest() -> dict | None:
    raw = kv_get(DIGEST_KEY)
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None


def _scheduled(now: datetime) -> datetime:
    """Se prepara a la hora del check-in de la mañana (08:30 si no hay)."""
    raw = get_settings().checkin_morning.strip() or "08:30"
    try:
        hour, minute = (int(part) for part in raw.split(":"))
    except ValueError:
        hour, minute = 8, 30
    return now.replace(hour=hour, minute=minute, second=0, microsecond=0)


def is_due(now: datetime | None = None) -> bool:
    """Ya es la hora de hoy y el resumen de hoy aún no está hecho."""
    now = now or now_local()
    digest = load_digest()
    if now < _scheduled(now) or (digest and digest.get("date") == now.date().isoformat()):
        return False
    last = kv_get(ATTEMPT_KEY)
    if last:
        try:
            if now - datetime.fromisoformat(last) < RETRY_AFTER:
                return False
        except ValueError:
            pass
    return True


async def refresh(llm: LLMClient | None) -> dict | None:
    """Prepara y guarda el resumen de hoy. Si no se ha podido leer ninguna
    noticia, no guarda nada (queda el de ayer) y se reintenta más tarde."""
    now = now_local()
    await asyncio.to_thread(kv_set, ATTEMPT_KEY, now.isoformat())
    articles = await fetch_articles()
    if not articles:
        log.error("Noticias: no se ha podido leer ningún medio")
        return None
    picked, curated = await choose(articles, llm)
    digest = {
        "date": now.date().isoformat(),
        "generated_at": now.isoformat(),
        "curated": curated,
        "items": [
            {**asdict(a), "published": a.published.astimezone(timezone.utc).isoformat()} for a in picked
        ],
    }
    await asyncio.to_thread(kv_set, DIGEST_KEY, json.dumps(digest, ensure_ascii=False))
    return digest


async def refresh_if_due(llm: LLMClient | None) -> bool:
    if not await asyncio.to_thread(is_due):
        return False
    return await refresh(llm) is not None


def todays_headlines() -> list[dict]:
    """Las noticias de hoy (para el check-in de la mañana); vacío si aún no están."""
    digest = load_digest()
    if not digest or digest.get("date") != now_local().date().isoformat():
        return []
    return digest.get("items", [])
