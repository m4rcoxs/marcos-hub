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
    <title>Sin fecha, se descarta</title>
    <link>https://example.com/sin-fecha</link>
  </item>
</channel></rss>"""


def _article(i: int, category: str, hours_ago: float = 1) -> Article:
    published = datetime.now(timezone.utc) - timedelta(hours=hours_ago)
    return Article(f"Titular {i}", f"https://example.com/{i}", "Medio", category, f"Entradilla {i}", published)


ARTICLES = [_article(i, c, hours_ago=i) for i, c in enumerate(news_service.CATEGORIES * 3)]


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
    assert len(articles) == 1
    assert articles[0].title == "El Atlético gana en Old Trafford"
    assert articles[0].summary == "El conjunto de Simeone se impone con dos goles."
    assert (articles[0].source, articles[0].category) == ("El País", "Deportes")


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
    picked, curated = asyncio.run(news_service.choose(ARTICLES, llm))

    assert curated and "Titular 1" in llm.prompts[0]
    # Ordenadas por tema; titular y enlace son los del periódico.
    assert [(a.title, a.category) for a in picked] == [
        ("Titular 0", "España"),
        ("Titular 1", "Economía"),
        ("Titular 3", "Deportes"),
    ]
    assert picked[1].link == "https://example.com/1" and picked[1].summary == "Resumen de la IA."


def test_without_ai_mixes_topics():
    picked, curated = asyncio.run(news_service.choose(ARTICLES, None))
    assert not curated and len(picked) == news_service.HOW_MANY
    assert {a.category for a in picked} == set(news_service.CATEGORIES)
    # Si la IA responde algo inservible, se hace igual que sin IA.
    picked_bad, curated_bad = asyncio.run(news_service.choose(ARTICLES, FakeLLM("no sé")))
    assert not curated_bad and [a.link for a in picked_bad] == [a.link for a in picked]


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
    text = sent[-2][1]  # el último mensaje son los botones de hábitos
    # Los titulares van solo en el botón de Noticias; la mañana acaba con el enlace.
    assert "Titular A" not in text
    assert text.endswith("🔗 Abre el HUB: https://marcos-hub-rho.vercel.app")

    asyncio.run(bot.handle_update(update("/resumen")))
    assert "Abre el HUB" not in sent[-2][1]  # el de la noche no lo lleva, que ya es largo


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

    # Si el último resumen es de otro día, se dice.
    kv_set(news_service.DIGEST_KEY, json.dumps({"date": "2000-01-01", "items": items}))
    asyncio.run(bot.handle_update(update("/noticias")))
    assert sent[-1][1].startswith("📰 Titulares más recientes:")
