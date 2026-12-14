"""Noticias: lectura de los RSS, selección (con y sin IA), cuándo se
preparan y los titulares del botón de Noticias. Nada sale a internet."""

import asyncio
import json
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime

from app.kv import kv_set
from app.services import news_service
from app.services.news_service import Article
from app.timeutil import now_local

RSS = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title> El Atlético gana en Old Trafford </title>
    <link>https://example.com/atleti</link>
    <description>&lt;p&gt;El conjunto de Simeone se impone&amp;amp;nbsp;con dos goles.&lt;/p&gt;</description>
    <pubDate>{recent}</pubDate>
  </item>
  <item>
    <title>Canva launches Craft</title>
    <link>https://example.com/canva</link>
    <description>Canva has released Craft. The article Canva launches Craft appeared first on THE DECODER.</description>
    <pubDate>{recent}</pubDate>
  </item>
  <item>
    <title>Sin fecha, se descarta</title>
    <link>https://example.com/sin-fecha</link>
  </item>
</channel></rss>"""


def _article(i: int, category: str, hours_ago: float = 1) -> Article:
    published = datetime.now(timezone.utc) - timedelta(hours=hours_ago)
    return Article(f"Titular {i}", f"https://example.com/{i}", "Medio", category, f"Entradilla {i}", published)


ARTICLES = [_article(i, c, hours_ago=i) for i, c in enumerate(news_service.CATEGORIES * 3)]
REAL_FETCH = news_service.fetch_articles  # conftest la cambia en cada test para no salir a internet


class FakeLLM:
    def __init__(self, reply: str):
        self.reply = reply
        self.prompts: list[str] = []

    async def complete(self, messages, tools):
        self.prompts.append(messages[-1]["content"])
        return {"content": self.reply}


def _reset():
    kv_set(news_service.DIGEST_KEY, "")
    kv_set(news_service.ATTEMPT_KEY, "")


def test_parse_feed_cleans_html_and_skips_undated():
    recent = format_datetime(datetime.now(timezone.utc))
    articles = news_service.parse_feed(RSS.format(recent=recent).encode(), "El País", "Deportes")
    assert len(articles) == 2
    assert articles[0].title == "El Atlético gana en Old Trafford"
    assert articles[0].summary == "El conjunto de Simeone se impone con dos goles."
    assert articles[1].summary == "Canva has released Craft."
    assert (articles[0].source, articles[0].category) == ("El País", "Deportes")


def test_parse_feed_takes_each_photo_in_https_only():
    recent = format_datetime(datetime.now(timezone.utc))
    item = "<item><title>T{i}</title><link>https://m.example/{i}</link><pubDate>{d}</pubDate>{extra}</item>"
    extras = [
        '<media:content url="https://img.example/video.mp4" medium="video"/><media:content url="https://img.example/a.jpg" medium="image"/>',
        '<enclosure url="https://img.example/b.jpg" type="image/jpeg"/>',
        '<description>&lt;img src="https://img.example/c.jpg?w=1&amp;amp;h=2"&gt; Texto</description>',
        '<media:thumbnail url="http://img.example/inseguro.jpg"/>',
    ]
    xml = (
        '<rss xmlns:media="http://search.yahoo.com/mrss/"><channel>'
        + "".join(item.format(i=i, d=recent, extra=e) for i, e in enumerate(extras))
        + "</channel></rss>"
    )
    images = [a.image for a in news_service.parse_feed(xml.encode(), "Medio", "España")]
    assert images == ["https://img.example/a.jpg", "https://img.example/b.jpg", "https://img.example/c.jpg?w=1&h=2", None]


def test_ai_choice_keeps_real_titles_and_links():
    reply = json.dumps(
        {
            "noticias": [
                {"id": 1, "tema": "Economía", "resumen": "Resumen de la IA."},
                {"id": 1, "tema": "Economía", "resumen": "Repetida: se ignora."},
                {"id": 99, "tema": "España", "resumen": "No existe: se ignora."},
                {"id": 0, "tema": "Inventado", "resumen": "Tema raro: se queda el del medio."},
                {"id": 3, "tema": "Deportes", "resumen": "Otro."},
            ]
        }
    )
    llm = FakeLLM(f"```json\n{reply}\n```")
    picked, field, curated = asyncio.run(news_service.choose(ARTICLES, llm))

    assert curated and "Titular 1" in llm.prompts[0]
    assert field == [] and "campo" not in llm.prompts[0]  # sin medios de su campo, no se pide
    # Ordenadas por tema; titular y enlace son los del periódico. La IA solo
    # ha elegido 3 válidas: se completa hasta 6 con las más recientes que
    # faltan (Tecnología, la 2, y luego una más de España y de Economía).
    assert [(a.title, a.category) for a in picked] == [
        ("Titular 0", "España"),
        ("Titular 4", "España"),
        ("Titular 1", "Economía"),
        ("Titular 5", "Economía"),
        ("Titular 2", "Tecnología"),
        ("Titular 3", "Deportes"),
    ]
    assert picked[2].link == "https://example.com/1" and picked[2].summary == "Resumen de la IA."
    assert picked[4].summary == "Entradilla 2"  # las añadidas llevan su entradilla


def test_without_ai_mixes_topics():
    picked, _, curated = asyncio.run(news_service.choose(ARTICLES, None))
    assert not curated and len(picked) == news_service.HOW_MANY
    assert {a.category for a in picked} == set(news_service.CATEGORIES)
    # Si la IA responde algo inservible, se hace igual que sin IA.
    picked_bad, _, curated_bad = asyncio.run(news_service.choose(ARTICLES, FakeLLM("no sé")))
    assert not curated_bad and [a.link for a in picked_bad] == [a.link for a in picked]


def _field(i: int, source: str, category: str, hours_ago: float) -> Article:
    published = datetime.now(timezone.utc) - timedelta(hours=hours_ago)
    return Article(f"Field {i}", f"https://field.example/{i}", source, category, f"Lead {i}", published)


# 0-11: las de siempre; 12: Una al Día; 13-14: The Hacker News; 15-16: The Decoder.
FIELD_ARTICLES = [
    _field(12, "Una al Día", "Ciberseguridad", 30),
    _field(13, "The Hacker News", "Ciberseguridad", 2),
    _field(14, "The Hacker News", "Ciberseguridad", 5),
    _field(15, "The Decoder", "IA", 1),
    _field(16, "The Decoder", "IA", 3),
]


def test_field_block_is_one_per_source_apart_from_the_six():
    reply = json.dumps(
        {
            "noticias": [{"id": i, "resumen": "R"} for i in (0, 1, 2, 3)] + [{"id": 13, "resumen": "Va aparte"}],
            "campo": [
                {"id": 14, "resumen": "Resumen en español."},
                {"id": 13, "resumen": "Segunda del mismo medio: se ignora."},
                {"id": 0, "resumen": "No es de su campo: se ignora."},
                {"id": 12, "resumen": "La de Una al Día."},
            ],
        }
    )
    llm = FakeLLM(reply)
    picked, field, curated = asyncio.run(news_service.choose(ARTICLES + FIELD_ARTICLES, llm))

    assert curated and "The Hacker News, The Decoder" in llm.prompts[0]
    assert all(a.category in news_service.CATEGORIES for a in picked)  # su campo no se mezcla
    # Una de cada medio, en su orden; la que la IA no eligió, la más reciente.
    assert [(a.source, a.title, a.summary) for a in field] == [
        ("Una al Día", "Field 12", "La de Una al Día."),
        ("The Hacker News", "Field 14", "Resumen en español."),
        ("The Decoder", "Field 15", "Lead 15"),
    ]

    # Sin IA, la más reciente de cada medio.
    _, field, _ = asyncio.run(news_service.choose(ARTICLES + FIELD_ARTICLES, None))
    assert [a.title for a in field] == ["Field 12", "Field 13", "Field 15"]


def test_una_al_dia_brings_only_its_latest_from_these_days(monkeypatch):
    feeds = {
        "Una al Día": [_field(1, "Una al Día", "Ciberseguridad", 50), _field(2, "Una al Día", "Ciberseguridad", 70),
                       _field(3, "Una al Día", "Ciberseguridad", 100)],
        "The Hacker News": [_field(4, "The Hacker News", "Ciberseguridad", 30)],
        "The Decoder": [_field(5, "The Decoder", "IA", 10), _field(6, "The Decoder", "IA", 20)],
    }
    async def fake_fetch(client, source, category, url):
        return feeds.get(source, [])
    monkeypatch.setattr(news_service, "_fetch", fake_fetch)

    titles = [a.title for a in asyncio.run(REAL_FETCH())]
    # De Una al Día, la última de los tres últimos días; de los demás, las de
    # 24 horas, o las de 3 días si en 24 horas no han publicado (fin de semana).
    assert titles == ["Field 1", "Field 4", "Field 5", "Field 6"]


def test_field_feed_keeps_to_24_hours_when_it_has_news(monkeypatch):
    feeds = {"The Hacker News": [_field(1, "The Hacker News", "Ciberseguridad", 2),
                                 _field(2, "The Hacker News", "Ciberseguridad", 30)]}
    async def fake_fetch(client, source, category, url):
        return feeds.get(source, [])
    monkeypatch.setattr(news_service, "_fetch", fake_fetch)

    assert [a.title for a in asyncio.run(REAL_FETCH())] == ["Field 1"]


def test_digest_is_made_once_a_day_after_its_time(client, monkeypatch):
    _reset()
    now = now_local()
    async def fake_fetch():
        return ARTICLES
    monkeypatch.setattr(news_service, "fetch_articles", fake_fetch)

    # Antes de la hora no se prepara.
    monkeypatch.setattr(news_service.get_settings(), "checkin_morning", f"{(now + timedelta(hours=1)):%H:%M}")
    if (now + timedelta(hours=1)).date() == now.date():
        assert not news_service.is_due(now)

    # A su hora, sí; y una vez hecho, no se repite ese día.
    monkeypatch.setattr(news_service.get_settings(), "checkin_morning", "00:00")
    assert asyncio.run(news_service.refresh_if_due(None))
    assert not news_service.is_due()

    body = client.get("/api/news").json()
    assert body["date"] == now.date().isoformat() and len(body["items"]) == news_service.HOW_MANY
    assert {"title", "link", "source", "category", "summary", "published"} <= set(body["items"][0])
    assert body["field"] == []

    # Uno de hoy hecho antes de que hubiera bloque de Ciberseguridad e IA se rehace.
    old = news_service.load_digest()
    del old["field"]
    kv_set(news_service.DIGEST_KEY, json.dumps(old))
    kv_set(news_service.ATTEMPT_KEY, "")
    assert news_service.is_due()


def test_without_any_feed_keeps_yesterday_and_waits_to_retry(client, monkeypatch):
    _reset()
    yesterday = {"date": "2000-01-01", "generated_at": None, "items": [{"title": "Vieja"}]}
    kv_set(news_service.DIGEST_KEY, json.dumps(yesterday))
    monkeypatch.setattr(news_service.get_settings(), "checkin_morning", "00:00")

    assert not asyncio.run(news_service.refresh_if_due(None))  # sin medios: no se guarda nada
    assert news_service.load_digest()["date"] == "2000-01-01"
    assert not news_service.is_due()  # y no se reintenta hasta pasados unos minutos


def test_morning_checkin_ends_with_the_web_link_not_headlines(client, monkeypatch):
    from tests.test_telegram import make_bot, update

    _reset()
    bot, sent = make_bot()
    items = [{"title": "Titular A", "source": "El País"}, {"title": "Titular B", "source": "Marca"}]
    kv_set(news_service.DIGEST_KEY, json.dumps({"date": now_local().date().isoformat(), "items": items}))
    asyncio.run(bot.handle_update(update("/hoy")))
    text = sent[-1][1]
    # Los titulares van solo en el botón de Noticias; la mañana acaba con el enlace.
    assert "Titular A" not in text
    assert text.endswith("🔗 Abre el HUB: https://marcos-hub-rho.vercel.app")

    asyncio.run(bot.handle_update(update("/resumen")))
    assert "Abre el HUB" not in sent[-1][1]  # el de la noche no lo lleva, que ya es largo


def test_noticias_command_sends_latest_headlines(client):
    from tests.test_telegram import make_bot, update

    _reset()
    bot, sent = make_bot()
    asyncio.run(bot.handle_update(update("/noticias")))
    assert "Aún no hay noticias" in sent[-1][1]

    items = [{"title": "Titular A", "source": "El País"}, {"title": "Titular B", "source": "Marca"}]
    kv_set(news_service.DIGEST_KEY, json.dumps({"date": now_local().date().isoformat(), "items": items}))
    asyncio.run(bot.handle_update(update("/noticias")))
    assert sent[-1][1] == (
        "📰 Titulares de hoy:\n• Titular A\n• Titular B\n\n🔗 Abre el HUB: https://marcos-hub-rho.vercel.app"
    )

    # Con bloque de Ciberseguridad e IA, va detrás, con su medio.
    field = [{"title": "PHP patches", "source": "The Hacker News"}]
    kv_set(news_service.DIGEST_KEY, json.dumps({"date": now_local().date().isoformat(), "items": items, "field": field}))
    asyncio.run(bot.handle_update(update("/noticias")))
    assert "• Titular B\n\n🛡️ Ciberseguridad e IA:\n• PHP patches (The Hacker News)\n\n🔗" in sent[-1][1]

    # Si el último resumen es de otro día, se dice.
    kv_set(news_service.DIGEST_KEY, json.dumps({"date": "2000-01-01", "items": items}))
    asyncio.run(bot.handle_update(update("/noticias")))
    assert sent[-1][1].startswith("📰 Titulares más recientes:")


# ── Botón de actualizar ─────────────────────────────────────────────
def _madrid(hour: int, minute: int = 0, day: int = 7):
    from zoneinfo import ZoneInfo

    return datetime(2026, 12, day, hour, minute, tzinfo=ZoneInfo("Europe/Madrid"))


def _with_gemini(monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "gemini_api_key", "clave-de-prueba")
    kv_set(news_service.ai_quota.KEY, "")


def _digest_on(day: str):
    kv_set(news_service.DIGEST_KEY, json.dumps({"date": day, "items": [], "field": []}))


def test_refreshes_keep_one_for_the_morning_digest(monkeypatch):
    _with_gemini(monkeypatch)
    quota = news_service.ai_quota
    _digest_on("2026-12-07")
    # El cupo de Google vuelve a las 9:00 de España (medianoche en California).
    assert quota.next_reset(_madrid(10)) == _madrid(9, day=8)
    # A las 10: el resumen de mañana (8:30) cae antes de que vuelva el cupo,
    # así que se le guarda una; y dos más de reserva.
    assert news_service.refreshes_left(_madrid(10)) == 20 - 1 - news_service.SPARE
    # Entre el resumen (8:30) y las 9:00 el próximo resumen ya es con cupo nuevo.
    assert news_service.refreshes_left(_madrid(8, 45)) == 20 - news_service.SPARE
    for _ in range(5):
        quota.count(_madrid(11))
    assert news_service.refreshes_left(_madrid(12)) == 20 - 5 - 1 - news_service.SPARE
    # Al día siguiente, pasadas las 9:00, se empieza de cero.
    _digest_on("2026-12-08")
    assert news_service.refreshes_left(_madrid(10, day=8)) == 20 - 1 - news_service.SPARE
    # Si Google dice que se acabó, se acabó, digan lo que digan las cuentas.
    quota.exhausted(_madrid(10, day=8))
    assert news_service.refreshes_left(_madrid(10, day=8)) == 0


def test_refresh_button(client, monkeypatch):
    _reset()
    # Sin Gemini no hay cupo que contar: el botón no lleva número.
    assert client.get("/api/news").json()["refreshes_left"] is None

    async def some():
        return ARTICLES

    monkeypatch.setattr(news_service, "fetch_articles", some)
    body = client.post("/api/news/refresh").json()
    assert len(body["items"]) == news_service.HOW_MANY

    _with_gemini(monkeypatch)
    monkeypatch.setattr("app.api.news.get_news_llm", lambda: None)
    assert client.get("/api/news").json()["refreshes_left"] > 0
    news_service.ai_quota.exhausted(now_local())
    assert client.get("/api/news").json()["refreshes_left"] == 0
    response = client.post("/api/news/refresh")
    assert response.status_code == 429 and "actualizaciones" in response.json()["detail"]


def test_every_gemini_request_counts_and_a_daily_429_empties_it(monkeypatch):
    import httpx

    from app.agent.llm import LLMError, OpenAICompatibleLLM

    _with_gemini(monkeypatch)
    replies = [httpx.Response(200, json={"choices": [{"message": {"content": "hola"}}]})]

    def handler(request):
        return replies.pop(0)

    llm = OpenAICompatibleLLM("https://gemini.test", "k", "m", provider="gemini")
    monkeypatch.setattr(llm, "_client", lambda: httpx.AsyncClient(base_url="https://gemini.test", transport=httpx.MockTransport(handler)))
    asyncio.run(llm.complete([{"role": "user", "content": "hola"}], []))
    assert news_service.ai_quota.used(now_local()) == 1

    replies.append(httpx.Response(429, text='{"error": {"details": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}}'))
    try:
        asyncio.run(llm.complete([{"role": "user", "content": "hola"}], []))
    except LLMError:
        pass
    assert news_service.ai_quota.used(now_local()) == news_service.ai_quota.limit()
