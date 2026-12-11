"""Ayudas: la lista, que la IA no pueda inventarse un plazo, la revisión
semanal, las propuestas del BOE/BOJA/UMA y el aviso del día."""

import asyncio
import json
from datetime import date, datetime

import httpx
import pytest
from sqlmodel import Session, delete, select

from app.db import engine
from app.kv import kv_set
from app.models import Aid, Notice, Task
from app.services import aid_service
from app.services.aid_catalog import DEFAULTS
from app.services.aid_service import (
    FORCE_AI,
    SEEDED_KEY,
    STATE_KEY,
    date_mentioned,
    interesting,
    page_text,
    parse_boe,
    parse_boja,
    parse_listing,
    read_deadline,
)

TODAY = date(2026, 12, 11)


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    with Session(engine) as session:
        session.execute(delete(Aid))
        session.execute(delete(Notice))
        session.commit()
    kv_set(SEEDED_KEY, "1")  # sin la lista inicial, salvo en la prueba que la mira
    kv_set(STATE_KEY, "{}")
    monkeypatch.setattr(aid_service, "today", lambda: TODAY)


class FakeLLM:
    def __init__(self, reply: dict | str):
        self.reply = reply if isinstance(reply, str) else json.dumps(reply, ensure_ascii=False)
        self.calls = 0

    async def complete(self, messages, tools):
        self.calls += 1
        return {"content": self.reply}


class Page:
    def __init__(self, text: str):
        self.text = text


def serve(monkeypatch, pages: dict[str, str]):
    def fake(url, json_api=False):
        if url not in pages:
            raise httpx.ConnectError("no está")
        return Page(pages[url])

    monkeypatch.setattr(aid_service, "http_get", fake)


def add(**fields) -> Aid:
    with Session(engine) as session:
        aid = Aid(**({"name": "Beca de prueba", "org": "UMA"} | fields))
        session.add(aid)
        session.commit()
        session.refresh(aid)
        return aid


# ── La lista ────────────────────────────────────────────────────────
def test_first_time_creates_the_list_once(client):
    kv_set(SEEDED_KEY, "")
    items = client.get("/api/aids").json()["items"]
    assert len(items) == len(DEFAULTS)
    mec = next(a for a in items if a["name"] == "Beca general del Ministerio")
    assert mec["status"] == "pedida"  # Marcos ya la pidió
    # Lo que Marcos borra no vuelve.
    client.delete(f"/api/aids/{mec['id']}")
    assert len(client.get("/api/aids").json()["items"]) == len(DEFAULTS) - 1


def test_catalog_dates_make_sense():
    for fields in DEFAULTS:
        if fields.get("opens") and fields.get("closes"):
            assert fields["opens"] <= fields["closes"], fields["name"]
        assert fields["category"] in aid_service.CATEGORIES
        assert fields["url"].startswith("https://")


def test_create_update_delete_and_undo(client):
    body = client.post(
        "/api/aids",
        json={"name": "  Beca del pueblo ", "url": "ronda.es/becas", "closes": "2027-01-20", "category": "becas"},
    ).json()
    aid = body["items"][0]
    assert aid["name"] == "Beca del pueblo"
    assert aid["url"] == "https://ronda.es/becas"
    assert aid["watch_url"] == "https://ronda.es/becas"  # lo apuntado a mano también se revisa
    assert aid["status"] == "interesa" and aid["source"] == "manual"

    changed = client.patch(f"/api/aids/{aid['id']}", json={"status": "pedida", "opens": None}).json()["items"][0]
    assert changed["status"] == "pedida"

    client.delete(f"/api/aids/{aid['id']}")
    assert client.get("/api/aids").json()["items"] == []
    restored = client.post("/api/aids/restore", json=changed).json()["items"][0]
    assert restored["name"] == "Beca del pueblo" and restored["status"] == "pedida"


def test_rejects_bad_links_and_dates(client):
    assert client.post("/api/aids", json={"name": "X", "url": "javascript:alert(1)"}).status_code == 422
    assert client.post("/api/aids", json={"name": "X", "opens": "2027-02-01", "closes": "2027-01-01"}).status_code == 422
    aid = add()
    assert client.patch(f"/api/aids/{aid.id}", json={"status": "regalada"}).status_code == 422
    assert client.patch(f"/api/aids/{aid.id}", json={"review": True}).status_code == 422
    evil = {"name": "X", "url": "javascript:alert(1)"}
    assert client.post("/api/aids/restore", json=evil).status_code == 422


def test_deadline_becomes_an_entrega(client):
    aid = add(name="Beca de alojamiento", opens=date(2026, 11, 17), closes=date(2026, 12, 18))
    first = client.post(f"/api/aids/{aid.id}/deadline").json()["items"][0]
    assert first["task_id"]
    # Dos veces no la duplica.
    assert client.post(f"/api/aids/{aid.id}/deadline").json()["items"][0]["task_id"] == first["task_id"]
    with Session(engine) as session:
        task = session.get(Task, first["task_id"])
        assert task.title == "Pedir Beca de alojamiento"
        assert task.due_date == date(2026, 12, 18)
    closed = add(closes=date(2026, 10, 7))
    assert client.post(f"/api/aids/{closed.id}/deadline").status_code == 422


def test_profile(client):
    assert "Ronda" in client.get("/api/aids").json()["profile"]
    assert client.put("/api/aids/profile", json={"profile": "21 años, tercero"}).json()["profile"] == "21 años, tercero"


def test_assistant_does_not_see_aids(client):
    from app.agent.tools import TOOL_SCHEMAS

    assert not [t for t in TOOL_SCHEMAS if "aid" in t["function"]["name"] or "ayuda" in t["function"]["name"]]


# ── Que la IA no se invente fechas ──────────────────────────────────
UMA_PAGE = (
    "<html><nav>Menú que cambia</nav><body>Antes del cuerpo del contenido Curso 2027/2028 Becas de "
    "alojamiento. Plazo de solicitud desde las 9:00 horas del 16 de noviembre de 2027 hasta las 14:00 "
    "horas del 17 de diciembre de 2027 La presentación de solicitudes se hará on-line Después de cuerpo "
    "del contenido Pie</body></html>"
)
QUOTE = "desde las 9:00 horas del 16 de noviembre de 2027 hasta las 14:00 horas del 17 de diciembre de 2027"


def good_reply(**changes) -> dict:
    return {
        "encontrado": True,
        "abre": "2027-11-16",
        "cierra": "2027-12-17",
        "cita": QUOTE,
        "novedad": "Ya está la convocatoria del curso 2027/2028",
    } | changes


def test_page_text_keeps_only_the_body():
    text = page_text(UMA_PAGE)
    assert text.startswith("Curso 2027/2028") and "Menú" not in text and "Pie" not in text


@pytest.mark.parametrize(
    "quote, day, ok",
    [
        ("hasta las 14:00 horas del 18 de diciembre de 2026", date(2026, 12, 18), True),
        ("PLAZO DE SOLICITUD 06 dic 2025 - 05 ene 2026", date(2026, 1, 5), True),
        ("del 07/04/2026 al 19/05/2026", date(2026, 5, 19), True),
        ("hasta el 17 de diciembre", date(2026, 12, 17), True),  # sin año: vale el de alrededor
        ("hasta el 18 de diciembre de 2026", date(2027, 12, 18), False),  # otro año
        ("hasta el 18 de diciembre de 2026", date(2026, 12, 8), False),  # el 8 no es el 18
        ("hasta el 17 de diciembre", date(2031, 12, 17), False),
    ],
)
def test_date_mentioned(quote, day, ok):
    assert date_mentioned(quote, day) is ok


def test_read_deadline_needs_the_quote_in_the_page():
    text = page_text(UMA_PAGE)
    assert read_deadline(json.dumps(good_reply()), text)[:2] == (date(2027, 11, 16), date(2027, 12, 17))
    # Una frase que no está en la página (inventada o "arreglada") no vale.
    assert read_deadline(json.dumps(good_reply(cita="Plazo hasta el 17 de diciembre de 2027")), text) is None
    # Una fecha que no sale en la frase, tampoco.
    assert read_deadline(json.dumps(good_reply(cierra="2027-12-20")), text) is None
    assert read_deadline(json.dumps(good_reply(abre="2027-11-01")), text) is None
    assert read_deadline('{"encontrado": false}', text) is None
    assert read_deadline("no sé", text) is None


# ── Revisión semanal ────────────────────────────────────────────────
URL = "https://www.uma.es/becas/info/164526/beca-de-alojamiento-uma/"


def run_check(llm) -> str:
    async def go():
        with Session(engine) as session:
            aid = aid_service._due_for_check(session)
            if aid is None:
                return "none"
            state = aid_service._state()
            result = await aid_service.check_one(session, aid, llm, state)
            session.add(aid)
            session.commit()
            aid_service._save_state(state)
            return result

    return asyncio.run(go())


def test_weekly_check(monkeypatch):
    aid = add(name="Beca de alojamiento", watch_url=URL, opens=date(2026, 11, 17), closes=date(2026, 12, 18),
              status="interesa")
    serve(monkeypatch, {URL: UMA_PAGE})
    llm = FakeLLM(good_reply())
    assert run_check(llm) == "baseline"  # la primera vez solo se guarda cómo está
    assert run_check(llm) == "none"  # y no vuelve a tocar hasta dentro de una semana
    assert llm.calls == 0

    with Session(engine) as session:  # pasa una semana sin cambios
        row = session.get(Aid, aid.id)
        row.checked_at = datetime(2026, 1, 1)
        session.add(row)
        session.commit()
    assert run_check(llm) == "same" and llm.calls == 0

    serve(monkeypatch, {URL: UMA_PAGE.replace("Pie", "Pie nuevo").replace("Curso", "Ojo: Curso")})
    with Session(engine) as session:
        row = session.get(Aid, aid.id)
        row.checked_at = datetime(2026, 1, 1)
        session.add(row)
        session.commit()
    assert run_check(llm) == "updated" and llm.calls == 1
    with Session(engine) as session:
        row = session.get(Aid, aid.id)
        assert (row.opens, row.closes) == (date(2027, 11, 16), date(2027, 12, 17))
        assert row.change_note == "Ya está la convocatoria del curso 2027/2028"
    pending = json.loads(aid_service.kv_get(STATE_KEY))["pending"]
    assert pending == ["Beca de alojamiento: Ya está la convocatoria del curso 2027/2028 "
                       "(plazo del 16 de noviembre al 17 de diciembre)."]


def test_check_ignores_an_older_call(monkeypatch):
    aid = add(watch_url=URL, closes=date(2028, 1, 10), page_hash=FORCE_AI)
    serve(monkeypatch, {URL: UMA_PAGE})
    assert run_check(FakeLLM(good_reply())) == "older"
    with Session(engine) as session:
        assert session.get(Aid, aid.id).closes == date(2028, 1, 10)


def test_check_failures_retry_tomorrow_without_losing_anything(monkeypatch):
    aid = add(watch_url=URL, closes=date(2026, 12, 18), page_hash="algo")
    assert run_check(FakeLLM(good_reply())) == "error"  # sin internet
    with Session(engine) as session:
        row = session.get(Aid, aid.id)
        assert row.closes == date(2026, 12, 18) and row.page_hash == "algo"
    assert run_check(FakeLLM(good_reply())) == "none"  # no lo reintenta en cada pasada del cron

    serve(monkeypatch, {URL: UMA_PAGE})
    with Session(engine) as session:
        row = session.get(Aid, aid.id)
        row.checked_at = None
        session.add(row)
        session.commit()
    assert run_check(FakeLLM("no hay JSON aquí")) == "nothing"
    with Session(engine) as session:
        assert session.get(Aid, aid.id).closes == date(2026, 12, 18)


# ── Propuestas ──────────────────────────────────────────────────────
def test_interesting_titles():
    assert interesting("Extracto de la Resolución de 4 de diciembre de 2026, de la Universidad de Málaga, por la "
                       "que se convocan becas de alojamiento para estudiantes de grado.")
    assert interesting("Resolución por la que se convocan ayudas para el alquiler de vivienda a jóvenes.")
    assert not interesting("Resolución de 1 de diciembre de 2026, de la Universidad de Jaén, por la que se convoca "
                           "concurso público de acceso para plazas de Profesor/a Ayudante Doctor/a.")
    assert not interesting("Extracto de la resolución por la que se convocan subvenciones para el fomento de la "
                           "moda andaluza dirigidas a empresas.")
    assert not interesting("Resolución por la que se publica la relación de subvenciones concedidas.")


def test_parse_sources():
    feed = (
        '<entry><content><ul><li><a href="http://www.juntadeandalucia.es/boja/2026/238/12.html">'
        "Extracto de la Orden por la que se convocan ayudas a jóvenes para el alquiler.</a></li>"
        '<li><a href="http://www.juntadeandalucia.es/boja/2026/238/13.html">Resolución por la que se convoca '
        "concurso de traslados.</a></li></ul></content></entry>"
    )
    boja = parse_boja(feed)
    assert [b["url"] for b in boja] == ["https://www.juntadeandalucia.es/boja/2026/238/12.html"]

    boe = {"data": {"sumario": {"diario": [{"seccion": [
        {"codigo": "5B", "departamento": [{"item": {
            "identificador": "BOE-B-2027-1", "titulo": "Extracto de la Resolución por la que se convocan becas "
            "de carácter general para el curso 2027-2028.", "url_html": "https://www.boe.es/x?id=BOE-B-2027-1"}}]},
        {"codigo": "2B", "departamento": {"item": [{
            "identificador": "BOE-A-2027-2", "titulo": "Resolución por la que se convocan ayudas de oposición."}]}},
    ]}]}}}
    assert [b["key"] for b in parse_boe(boe)] == ["BOE-B-2027-1"]

    listing = (
        '<a href="/becas/info/170000/beca-transporte-uma/">Becas de TRANSPORTE para estudios de Grado</a>'
        '<a href="https://www.uma.es/becas/info/2647/contacto/">Contacto del servicio</a>'
        '<a href="https://twitter.com/uma">Síguenos en redes</a>'
    )
    assert [i["url"] for i in parse_listing(listing, "https://www.uma.es/becas/cms/menu/becas-uma/")] == [
        "https://www.uma.es/becas/info/170000/beca-transporte-uma/"
    ]


def test_suggest_proposes_and_renews(monkeypatch, client):
    existing = add(name="Beca Adriano", org="Junta de Andalucía", watch_url="https://junta.es/adriano-2025")
    state = {"candidates": [
        {"key": "a", "title": "Convocatoria Beca Adriano curso 2026-2027", "url": "https://junta.es/adriano-2026",
         "source": "boja", "day": "2026-12-10"},
        {"key": "b", "title": "Becas de transporte para estudiantes de la UMA", "url": "https://www.uma.es/b",
         "source": "uma", "day": "2026-12-10"},
        {"key": "c", "title": "Ayudas para empresas de moda", "url": "https://x", "source": "boe", "day": "2026-12-10"},
    ]}
    llm = FakeLLM({
        "propuestas": [{"id": 1, "nombre": "Beca de transporte UMA", "organismo": "UMA", "categoria": "transporte",
                        "descripcion": "Para el autobús.", "cuantia": "", "requisitos": ""}],
        "actualiza": [{"id": 0, "ayuda": existing.id}],
    })

    async def go():
        with Session(engine) as session:
            return await aid_service.suggest(session, llm, state)

    assert asyncio.run(go()) == 1
    assert state["candidates"] == [] and state["pending"] == ["Hay 1 ayuda nueva por revisar en Ayudas."]
    with Session(engine) as session:
        renewed = session.get(Aid, existing.id)
        assert renewed.watch_url == "https://junta.es/adriano-2026" and renewed.page_hash == FORCE_AI
        proposal = session.exec(select(Aid).where(Aid.review == True)).one()  # noqa: E712
        assert proposal.url == "https://www.uma.es/b"  # el enlace sale de la fuente, no de la IA
        assert proposal.category == "transporte" and proposal.page_hash == FORCE_AI
    # Aceptarla.
    accepted = client.patch(f"/api/aids/{proposal.id}", json={"review": False}).json()
    assert not next(a for a in accepted["items"] if a["id"] == proposal.id)["review"]
    # Una semana sin volver a preguntar a la IA.
    state["candidates"] = [{"key": "d", "title": "Otra beca", "url": "https://y", "source": "boe", "day": "2026-12-11"}]
    assert asyncio.run(go()) == 0 and llm.calls == 1


def test_uma_listing_first_read_is_only_a_baseline(monkeypatch):
    page = '<a href="/becas/info/164526/beca-de-alojamiento-uma/">Becas de ALOJAMIENTO para estudios de Grado</a>'
    serve(monkeypatch, {url: page for url in aid_service.UMA_LISTINGS})
    state: dict = {"scan_day": TODAY.isoformat()}
    aid_service.scan_sources(state, deadline=float("inf"))
    assert state["candidates"] == []
    page += '<a href="/becas/info/170000/beca-transporte-uma/">Becas de TRANSPORTE para estudios de Grado</a>'
    serve(monkeypatch, {url: page for url in aid_service.UMA_LISTINGS})
    state["uma_day"] = "2026-12-01"
    aid_service.scan_sources(state, deadline=float("inf"))
    assert [c["key"] for c in state["candidates"]] == ["https://www.uma.es/becas/info/170000/beca-transporte-uma/"]


# ── Avisos ──────────────────────────────────────────────────────────
def test_one_notice_a_day(monkeypatch):
    add(name="Beca de alojamiento", status="interesa", opens=date(2026, 12, 1), closes=date(2026, 12, 18))
    add(name="Otra que no me interesa", opens=date(2026, 12, 1), closes=date(2026, 12, 18))
    state: dict = {}
    with Session(engine) as session:
        aid_service.opening_notices(session, state)
        aid_service.opening_notices(session, state)  # una vez por convocatoria
        assert state["pending"] == ["Ya puedes pedir Beca de alojamiento: hasta el 18 de diciembre."]

        monkeypatch.setattr(aid_service, "now_local", lambda: datetime(2026, 12, 11, 8, 0))
        assert not aid_service.flush_notice(session, state)  # antes de las 10, no
        monkeypatch.setattr(aid_service, "now_local", lambda: datetime(2026, 12, 11, 10, 30))
        assert aid_service.flush_notice(session, state)
        notice = session.exec(select(Notice)).one()
        assert notice.kind == "aids" and "Beca de alojamiento" in notice.body
        aid_service._pending(state, "Otra cosa")
        assert not aid_service.flush_notice(session, state)  # ya hubo uno hoy


def test_cron_runs_the_aids_without_internet(client, monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "cron_secret", "s3cret")
    response = client.post("/api/cron/tick", headers={"Authorization": "Bearer s3cret"})
    assert response.status_code == 200
    assert "aids" in response.json()
