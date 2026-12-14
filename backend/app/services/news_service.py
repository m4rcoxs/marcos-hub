"""Noticias del día: cada mañana, a la hora del check-in, se leen los RSS de
varios medios, la IA elige las más relevantes de las últimas 24 horas y les
escribe un resumen, y el resultado se guarda para la web y para Telegram.
Aparte va un bloque de Ciberseguridad e IA: una noticia de cada medio de
`FIELD_FEEDS`, elegida en la misma llamada a la IA.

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
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

import httpx

from app.agent.llm import LLMClient, LLMError, configured_providers
from app.config import get_settings
from app.kv import kv_get, kv_set
from app.services import ai_quota
from app.timeutil import now_local

log = logging.getLogger(__name__)

CATEGORIES = ("España", "Economía", "Tecnología", "Deportes")

# (medio, tema, RSS). Todos publican fecha y entradilla en cada noticia.
FEEDS = (
    ("El País", "España", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/portada"),
    ("El Mundo", "España", "https://e00-elmundo.uecdn.es/elmundo/rss/portada.xml"),
    ("Europa Press", "España", "https://www.europapress.es/rss/rss.aspx"),
    ("El País", "Economía", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/economia/portada"),
    ("Expansión", "Economía", "https://www.expansion.com/rss/portada.xml"),
    ("Xataka", "Tecnología", "https://www.xataka.com/feedburner.xml"),
    ("El País", "Tecnología", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/tecnologia/portada"),
    ("Marca", "Deportes", "https://www.marca.com/rss/portada.xml"),
    ("El País", "Deportes", "https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/deportes/portada"),
)

# Ciberseguridad e IA, el campo de Marcos: un bloque aparte, con una noticia
# de cada medio (los dos últimos, en inglés; el resumen va en español).
FIELD_FEEDS = (
    ("Una al Día", "Ciberseguridad", "https://unaaldia.hispasec.com/feed"),
    ("The Hacker News", "Ciberseguridad", "https://feeds.feedburner.com/TheHackersNews"),
    ("The Decoder", "IA", "https://the-decoder.com/feed/"),
)
# Una al Día publica su noticia del día (no todos los días): va siempre la
# última, sin elegir, si es de los últimos tres días.
DAILY = "Una al Día"
DAILY_WINDOW = timedelta(days=3)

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
    image: str | None = None  # la foto que manda el medio (siempre https)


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


MEDIA = "{http://search.yahoo.com/mrss/}"
CONTENT = "{http://purl.org/rss/1.0/modules/content/}encoded"
IMG_SRC = re.compile(r"""<img[^>]+src=["'](https://[^"']+)""", re.I)


def _image(item: ET.Element) -> str | None:
    """La foto de la noticia: la que el medio pone aparte (media:content,
    media:thumbnail o enclosure) o, si no, la primera del texto. Solo https:
    la web publicada no carga nada sin cifrar."""
    for tag in ("content", "thumbnail"):
        for el in item.iter(MEDIA + tag):
            url = el.get("url") or ""
            kind = f"{el.get('medium', '')} {el.get('type', '')}"
            if url.startswith("https://") and "video" not in kind and "audio" not in kind:
                return url
    enclosure = item.find("enclosure")
    if enclosure is not None and (enclosure.get("type") or "").startswith("image/"):
        url = enclosure.get("url") or ""
        if url.startswith("https://"):
            return url
    for text in (item.findtext(CONTENT), item.findtext("description")):
        found = IMG_SRC.search(html.unescape(text or ""))
        if found:
            return html.unescape(found.group(1))
    return None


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
        # Algunos medios cierran la entradilla con un "Leer" que lleva al artículo,
        # y otros (The Decoder) con "The article … appeared first on …".
        summary = _clean(item.findtext("description"))
        summary = re.sub(r"\s*(Leer|The (article|post) .{0,300}? appeared first on .*)\s*$", "", summary)
        summary = _short(summary, 300)
        articles.append(Article(title, link, source, category, summary, published, _image(item)))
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
    """Las noticias de las últimas 24 horas de todos los medios (de Una al Día,
    solo la última), sin repetir enlace."""
    feeds = FEEDS + FIELD_FEEDS
    async with httpx.AsyncClient(
        timeout=FEED_TIMEOUT, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0 (MarcosHub)"}
    ) as client:
        results = await asyncio.gather(*(_fetch(client, *feed) for feed in feeds))
    now = datetime.now(timezone.utc)
    seen: set[str] = set()
    articles = []
    field_sources = {source for source, _, _ in FIELD_FEEDS}
    for (source, _, _), feed_articles in zip(feeds, results):
        daily = source == DAILY
        since = now - (DAILY_WINDOW if daily else WINDOW)
        newest = sorted(feed_articles, key=lambda a: a.published, reverse=True)
        recent = [a for a in newest if a.published >= since]
        if not recent and source in field_sources:
            # Los fines de semana The Hacker News y The Decoder publican poco y
            # en 24 horas podían no tener nada: entonces valen las de 3 días.
            recent = [a for a in newest if a.published >= now - DAILY_WINDOW]
        for article in recent[: 1 if daily else PER_FEED]:
            if article.link not in seen:
                seen.add(article.link)
                articles.append(article)
    return articles


# ── Selección ───────────────────────────────────────────────────────
PROMPT = """Eres el editor de un resumen de noticias para Marcos, que vive en España. \
Abajo tienes noticias de las últimas 24 horas, numeradas, con su tema, medio, titular y entradilla.

Elige las {n} más relevantes e importantes del día entre las de España, Economía, Tecnología y Deportes:
- Al menos una de cada uno de esos temas.
- Si la misma noticia aparece en varios medios, elige solo una.
- Evita artículos de opinión, contenido patrocinado, horóscopos, ofertas, directos genéricos y noticias que no estén en castellano.
{field}- Para cada una escribe un resumen rápido en español: una o dos frases, máximo 200 caracteres, \
usando SOLO lo que dicen el titular y la entradilla (no inventes datos).

Responde únicamente con JSON, sin texto alrededor, con esta forma:
{{"noticias": [{{"id": 3, "tema": "Economía", "resumen": "..."}}]{field_json}}}

Noticias:
{articles}"""

FIELD_PROMPT = """
Aparte, para su bloque de Ciberseguridad e IA (Marcos trabaja en eso), elige UNA noticia de cada uno \
de estos medios: {sources}. De cada medio, la más relevante para alguien de ese campo; evita \
patrocinados, webinars y artículos de opinión. Estas pueden estar en inglés, pero su resumen va en español.
"""


def _is_field(article: Article) -> bool:
    return article.category not in CATEGORIES


def _prompt(articles: list[Article]) -> str:
    lines = [
        f"[{i}] ({a.category} · {a.source}) {a.title} — {_short(a.summary, 110)}" for i, a in enumerate(articles)
    ]
    sources = list(dict.fromkeys(a.source for a in articles if _is_field(a)))
    field = FIELD_PROMPT.format(sources=", ".join(sources)) if sources else ""
    field_json = ', "campo": [{"id": 51, "resumen": "..."}]' if sources else ""
    return PROMPT.format(n=HOW_MANY, field=field.lstrip("\n"), field_json=field_json, articles="\n".join(lines))


def _parse_choice(text: str, articles: list[Article]) -> tuple[list[Article], list[Article]]:
    """(noticias, las de Ciberseguridad e IA) que ha elegido la IA, con su
    resumen. Lo que no cuadre se descarta."""
    match = re.search(r"\{.*\}", text or "", re.DOTALL)
    if not match:
        return [], []
    try:
        reply = json.loads(match.group(0))
        chosen, field_chosen = reply.get("noticias", []), reply.get("campo", [])
    except (ValueError, AttributeError):
        return [], []
    picked: list[Article] = []
    for article, entry in _entries(chosen, articles):
        if _is_field(article) or any(p.link == article.link for p in picked):
            continue
        category = entry.get("tema") if entry.get("tema") in CATEGORIES else article.category
        picked.append(_with_summary(article, entry, category))
    field: list[Article] = []
    for article, entry in _entries(field_chosen, articles):
        # Una por medio: si la IA pone dos del mismo, vale la primera.
        if _is_field(article) and all(f.source != article.source for f in field):
            field.append(_with_summary(article, entry, article.category))
    return picked[:HOW_MANY], field


def _entries(chosen, articles: list[Article]):
    """(noticia, lo que dice la IA de ella) de cada id que exista."""
    for entry in chosen if isinstance(chosen, list) else []:
        if isinstance(entry, dict) and isinstance(entry.get("id"), int) and 0 <= entry["id"] < len(articles):
            yield articles[entry["id"]], entry


def _with_summary(article: Article, entry: dict, category: str) -> Article:
    summary = _short(_clean(str(entry.get("resumen") or "")), 260) or _short(article.summary, 200)
    return replace(article, category=category, summary=summary)


def pick_without_ai(articles: list[Article], already: list[Article] = ()) -> list[Article]:
    """Las más recientes, repartidas entre los temas, con su entradilla. Con
    `already`, completa esa lista hasta HOW_MANY sin repetirlas."""
    taken = {a.link for a in already}
    by_category = {
        c: sorted((a for a in articles if a.category == c and a.link not in taken),
                  key=lambda a: a.published, reverse=True)
        for c in CATEGORIES
    }
    picked: list[Article] = list(already)
    while len(picked) < HOW_MANY and any(by_category.values()):
        for category in CATEGORIES:
            if by_category[category] and len(picked) < HOW_MANY:
                article = by_category[category].pop(0)
                picked.append(replace(article, category=category, summary=_short(article.summary, 200)))
    return picked


def complete_field(field: list[Article], articles: list[Article]) -> list[Article]:
    """Una de cada medio de Ciberseguridad e IA, en su orden: a los que no ha
    elegido la IA (o sin IA) les toca la más reciente, con su entradilla."""
    by_source = {a.source: a for a in field}
    result = []
    for source, _, _ in FIELD_FEEDS:
        if source not in by_source:
            mine = sorted((a for a in articles if a.source == source and _is_field(a)),
                          key=lambda a: a.published, reverse=True)
            if not mine:
                continue  # ese medio no ha publicado (o no se ha podido leer)
            a = mine[0]
            by_source[source] = replace(a, summary=_short(a.summary, 200))
        result.append(by_source[source])
    return result


async def choose(articles: list[Article], llm: LLMClient | None) -> tuple[list[Article], list[Article], bool]:
    """(noticias elegidas, las de Ciberseguridad e IA, si las ha elegido la IA)."""
    if llm is not None:
        try:
            message = await llm.complete([{"role": "user", "content": _prompt(articles)}], [])
            picked, field = _parse_choice(message.get("content") or "", articles)
            if len(picked) >= 3:
                # Si elige menos de las que se piden (pasó: unos días solo
                # 4), se completan con las más recientes de cada tema.
                return _sorted(pick_without_ai(articles, picked)), complete_field(field, articles), True
            log.warning("Noticias: la IA no devolvió una selección válida; se usan las más recientes")
        except LLMError as exc:
            log.warning("Noticias: falló la IA (%s); se usan las más recientes", exc)
    return _sorted(pick_without_ai(articles)), complete_field([], articles), False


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
    if now < _scheduled(now):
        return False
    # Uno de hoy sin el bloque de Ciberseguridad e IA (de antes de añadirlo) se rehace.
    if digest and digest.get("date") == now.date().isoformat() and "field" in digest:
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
    if not any(not _is_field(a) for a in articles):
        log.error("Noticias: no se ha podido leer ningún medio")
        return None
    picked, field, curated = await choose(articles, llm)
    digest = {
        "date": now.date().isoformat(),
        "generated_at": now.isoformat(),
        "curated": curated,
        "items": [_stored(a) for a in picked],
        "field": [_stored(a) for a in field],
    }
    await asyncio.to_thread(kv_set, DIGEST_KEY, json.dumps(digest, ensure_ascii=False))
    return digest


def _stored(article: Article) -> dict:
    return {**asdict(article), "published": article.published.astimezone(timezone.utc).isoformat()}


# ── Actualizar a mano ───────────────────────────────────────────────
# Consultas de Gemini que no se tocan con el botón: por si hay que
# reintentar o el chat tira de Gemini porque Groq ha fallado.
SPARE = 2


class NoRefreshLeft(Exception):
    pass


def _next_digest(now: datetime) -> datetime:
    """Cuándo toca el próximo resumen automático."""
    today = _scheduled(now)
    digest = load_digest()
    done_today = bool(digest) and digest.get("date") == now.date().isoformat()
    return today + timedelta(days=1) if done_today else today


def refreshes_left(now: datetime | None = None) -> int | None:
    """Cuántas veces se puede actualizar a mano sin dejar sin IA el resumen
    de la mañana. El cupo de Gemini vuelve a las 9:00 y el resumen se hace a
    las 8:30, antes: si el próximo cae antes de que vuelva el cupo, se le
    guarda una consulta. None = las noticias no usan Gemini (sin límite que
    contar)."""
    if "gemini" not in configured_providers(get_settings()):
        return None
    now = now or now_local()
    reserve = 1 if _next_digest(now) < ai_quota.next_reset(now) else 0
    return max(0, ai_quota.limit() - ai_quota.used(now) - reserve - SPARE)


def refresh_resets_at(now: datetime | None = None) -> datetime:
    return ai_quota.next_reset(now or now_local())


async def refresh_now(llm: LLMClient | None) -> dict | None:
    """El botón de actualizar: lo mismo que el resumen de la mañana, si
    quedan consultas."""
    if await asyncio.to_thread(refreshes_left) == 0:
        raise NoRefreshLeft
    return await refresh(llm)


async def refresh_if_due(llm: LLMClient | None) -> bool:
    if not await asyncio.to_thread(is_due):
        return False
    return await refresh(llm) is not None
