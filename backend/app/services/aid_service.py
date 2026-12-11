"""Ayudas: becas, abonos de transporte, ayudas al alquiler… con su plazo.

La lista empieza con las que buscó Claude (`aid_catalog.py`) y se pone al
día sola, desde el cron (`tick`):

- **Revisión semanal**: cada ayuda con página oficial (`watch_url`) se lee
  una vez a la semana (una por pasada del cron, para no alargarlo). Si el
  texto no ha cambiado, no se hace nada más. Si ha cambiado, la IA busca en
  él el plazo y lo devuelve con la frase exacta donde lo ha leído: solo se
  acepta si esa frase está de verdad en la página y contiene las fechas.
  Así la IA nunca se inventa un plazo.
- **Propuestas**: cada día se apuntan las convocatorias de becas y ayudas
  del BOE y del BOJA, y cada semana los enlaces nuevos de las páginas de
  becas de la UMA. Una vez a la semana la IA elige, según la situación de
  Marcos (`profile`), las que le pueden servir (como mucho 3) y salen en
  "Nuevas, por revisar". Si una es la convocatoria nueva de una ayuda que
  ya está, en vez de proponerla se pone esa página a vigilar.
- **Avisos**: cuando abre el plazo de una que le interesa, cuando cambia un
  plazo o cuando hay propuestas, un solo aviso al día (a partir de las 10).

Todo lo que falla por algo de fuera se apunta con `log.warning` (Ajustes →
Errores) y se reintenta al día siguiente; nunca se borra nada por un fallo.
"""

import asyncio
import hashlib
import html
import json
import logging
import re
import time
from datetime import date, datetime, timedelta

import httpx
from sqlmodel import Session, col, func, select

from app.agent.llm import LLMClient, LLMError
from app.db import engine
from app.event_bus import bus
from app.kv import kv_get, kv_set
from app.models import Aid, Task
from app.services import notify_service, task_service
from app.services.aid_catalog import DEFAULT_PROFILE, DEFAULTS, UMA_LISTINGS
from app.services.project_service import ProjectRuleError, safe_url
from app.timeutil import now_local, now_utc

log = logging.getLogger(__name__)

CATEGORIES = ("becas", "transporte", "vivienda", "otras")
STATUSES = ("", "interesa", "pedida", "concedida", "descartada")

SEEDED_KEY = "aids.seeded"  # la lista inicial ya se creó (lo que Marcos borre no vuelve)
PROFILE_KEY = "aids.profile"
STATE_KEY = "aids.state"

CHECK_EVERY = timedelta(days=7)
RETRY_AFTER = timedelta(days=1)  # si no se pudo leer, se prueba al día siguiente
SUGGEST_EVERY = timedelta(days=7)
MAX_SUGGESTIONS = 3
AI_PER_DAY = 5  # consultas de la IA al día como mucho (Gemini gratis da unas 20, y las noticias van antes)
NOTICE_HOUR = 10  # el aviso del día sale a partir de esta hora
PAGE_TIMEOUT = 12.0
TEXT_LIMIT = 7000  # lo que se le pasa a la IA de cada página (Groq limita los tokens por minuto)
FORCE_AI = "?"  # `page_hash` así: la próxima revisión lee la página con la IA aunque no haya cambiado

BOJA_FEED = "https://www.juntadeandalucia.es/boja/distribucion/boja.xml"
BOE_SUMMARY = "https://www.boe.es/datosabiertos/api/boe/sumario/{day:%Y%m%d}"
BOE_SECTIONS = ("3", "5B")  # Otras disposiciones · Otros anuncios oficiales (los extractos de convocatorias)

MONTHS = ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre",
          "octubre", "noviembre", "diciembre")
SHORT_MONTHS = ("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")


class AidNotFound(Exception):
    pass


class AidRuleError(Exception):
    pass


def _notify() -> None:
    bus.publish("aids.changed")


def today() -> date:
    return now_local().date()


# ── Lista ───────────────────────────────────────────────────────────
def ensure_defaults(session: Session) -> None:
    """La primera vez, la lista inicial. Solo una vez: lo que Marcos borre
    no vuelve a aparecer."""
    if kv_get(SEEDED_KEY):
        return
    if session.exec(select(func.count()).select_from(Aid)).one() == 0:
        for position, fields in enumerate(DEFAULTS):
            session.add(Aid(**fields, position=float(position)))
        session.commit()
    kv_set(SEEDED_KEY, "1")


def list_aids(session: Session) -> list[Aid]:
    ensure_defaults(session)
    return list(session.exec(select(Aid).order_by(col(Aid.position), col(Aid.id))))


def _get(session: Session, aid_id: int) -> Aid:
    aid = session.get(Aid, aid_id)
    if aid is None:
        raise AidNotFound(f"No existe la ayuda {aid_id}")
    return aid


def _apply(aid: Aid, fields: dict) -> None:
    for key, value in fields.items():
        if key in ("url", "watch_url"):
            try:
                value = safe_url(value)
            except ProjectRuleError as exc:
                raise AidRuleError(str(exc)) from exc
        elif key == "category" and value not in CATEGORIES:
            raise AidRuleError(f"Tipo de ayuda no válido: {value}")
        elif key == "status" and value not in STATUSES:
            raise AidRuleError(f"Estado no válido: {value}")
        elif isinstance(value, str):
            value = value.strip()
        setattr(aid, key, value)
    if aid.opens and aid.closes and aid.closes < aid.opens:
        raise AidRuleError("El plazo no puede cerrar antes de abrir")


def create(session: Session, name: str, **fields) -> Aid:
    """Una ayuda apuntada a mano (el "+" de la sección)."""
    first = session.exec(select(func.min(Aid.position))).one()
    aid = Aid(name=name.strip(), source="manual", position=(first - 1.0) if first is not None else 0.0)
    _apply(aid, fields)
    if aid.watch_url == "" and aid.url:
        aid.watch_url = aid.url  # lo apuntado a mano también se revisa cada semana
    session.add(aid)
    session.commit()
    session.refresh(aid)
    _notify()
    return aid


def update(session: Session, aid_id: int, **changes) -> Aid:
    aid = _get(session, aid_id)
    dates_changed = any(k in changes for k in ("opens", "closes"))
    _apply(aid, changes)
    if dates_changed:
        aid.change_note = ""  # Marcos lo ha corregido a mano: lo que dijo la revisión ya no vale
    session.add(aid)
    session.commit()
    session.refresh(aid)
    _notify()
    return aid


def delete(session: Session, aid_id: int) -> None:
    session.delete(_get(session, aid_id))
    session.commit()
    _notify()


def restore(session: Session, fields: dict) -> Aid:
    """"Deshacer" tras borrar: vuelve igual, en su sitio."""
    fields = dict(fields)
    aid = Aid(name=fields.pop("name").strip())
    _apply(aid, fields)  # los enlaces se comprueban igual que al crearla
    session.add(aid)
    session.commit()
    session.refresh(aid)
    _notify()
    return aid


def add_deadline(session: Session, aid_id: int) -> Aid:
    """"Apuntar el plazo": una entrega con la fecha de cierre, para que salga
    en el calendario, en Próximos y en el plan de la mañana."""
    aid = _get(session, aid_id)
    if aid.task_id is not None:
        task = session.get(Task, aid.task_id)
        if task is not None and not task.archived and task.due_date == aid.closes:
            return aid  # ya está apuntada
    if aid.closes is None or aid.closes < today():
        raise AidRuleError("Esta ayuda no tiene un plazo abierto que apuntar")
    notes = " · ".join(part for part in ("Ayudas", aid.org, aid.url) if part)
    task = task_service.create_task(session, f"Pedir {aid.name}", notes=notes, due_date=aid.closes)
    aid.task_id = task.id
    session.add(aid)
    session.commit()
    session.refresh(aid)
    _notify()
    return aid


def get_profile() -> str:
    return kv_get(PROFILE_KEY) or DEFAULT_PROFILE


def set_profile(text: str) -> str:
    kv_set(PROFILE_KEY, text.strip())
    return get_profile()


def _iso_z(value: datetime | None) -> str | None:
    return value.isoformat() + "Z" if value else None  # UTC sin zona en la BD


def aid_out(aid: Aid) -> dict:
    return {
        "id": aid.id,
        "name": aid.name,
        "org": aid.org,
        "category": aid.category,
        "description": aid.description,
        "amount": aid.amount,
        "who": aid.who,
        "url": aid.url,
        "watch_url": aid.watch_url,
        "opens": aid.opens.isoformat() if aid.opens else None,
        "closes": aid.closes.isoformat() if aid.closes else None,
        "always_open": aid.always_open,
        "note": aid.note,
        "status": aid.status,
        "review": aid.review,
        "source": aid.source,
        "task_id": aid.task_id,
        "position": aid.position,
        "checked_at": _iso_z(aid.checked_at),
        "changed_at": _iso_z(aid.changed_at),
        "change_note": aid.change_note,
    }


def summary(session: Session) -> dict:
    aids = list_aids(session)
    checked = [a.checked_at for a in aids if a.checked_at and a.watch_url]
    return {
        "items": [aid_out(a) for a in aids],
        "profile": get_profile(),
        "last_check": _iso_z(max(checked)) if checked else None,
    }


# ── Estado de la revisión (en kv: en serverless no hay memoria) ────
def _state() -> dict:
    try:
        return json.loads(kv_get(STATE_KEY) or "{}")
    except ValueError:
        return {}


def _save_state(state: dict) -> None:
    kv_set(STATE_KEY, json.dumps(state, ensure_ascii=False))


def _pending(state: dict, line: str) -> None:
    lines = state.setdefault("pending", [])
    if line not in lines:
        lines.append(line)


# ── Leer páginas ────────────────────────────────────────────────────
def http_get(url: str, json_api: bool = False) -> httpx.Response:
    """Aparte para poder sustituirlo en las pruebas (nunca van a internet)."""
    headers = {"User-Agent": "Mozilla/5.0 (MarcosHub)", "Accept-Language": "es-ES,es"}
    if json_api:
        headers["Accept"] = "application/json"
    response = httpx.get(url, timeout=PAGE_TIMEOUT, follow_redirects=True, headers=headers)
    response.raise_for_status()
    return response


def page_text(raw: str) -> str:
    """El texto de una página, sin menús ni código. En las de la UMA, solo
    el cuerpo (lo de alrededor cambia y haría saltar la revisión)."""
    raw = re.sub(r"(?is)<(script|style|nav|header|footer|noscript|svg)\b[^>]*>.*?</\1>", " ", raw)
    text = html.unescape(re.sub(r"<[^>]+>", " ", raw))
    text = re.sub(r"\s+", " ", text).strip()
    start, end = text.find("Antes del cuerpo del contenido"), text.find("Después de cuerpo del contenido")
    if start >= 0 and end > start:
        text = text[start + len("Antes del cuerpo del contenido") : end]
    return text.replace("Trozos html editables", " ").strip()


def _fingerprint(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def focus(text: str, name: str, limit: int = TEXT_LIMIT) -> str:
    """Si la página es larga, los trozos que hablan de plazos o de la ayuda."""
    if len(text) <= limit:
        return text
    words = [w for w in re.findall(r"\w{5,}", name.lower())]
    pattern = r"plazo|solicitud|convocatoria" + "".join(f"|{re.escape(w)}" for w in words)
    spans: list[list[int]] = []
    for match in re.finditer(pattern, text, re.IGNORECASE):
        start, end = max(0, match.start() - 500), min(len(text), match.end() + 700)
        if spans and start <= spans[-1][1]:
            spans[-1][1] = max(spans[-1][1], end)
        else:
            spans.append([start, end])
    out = ""
    for start, end in spans:
        piece = text[start:end]
        if len(out) + len(piece) > limit:
            break
        out += piece + " … "
    return out or text[:limit]


# ── Que la IA no se invente fechas ──────────────────────────────────
def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").lower()).strip()


def date_mentioned(quote: str, day: date) -> bool:
    """¿Sale `day` escrita en la frase? En las formas que usan las webs
    oficiales: "17 de noviembre de 2026", "06 dic 2025", "17/11/2026"."""
    q = _norm(quote)
    d, m = day.day, day.month
    forms = (
        rf"\b0?{d}\s+de\s+{MONTHS[m - 1]}\b",
        rf"\b0?{d}\s+{SHORT_MONTHS[m - 1]}\b",
        rf"\b0?{d}[/.-]0?{m}[/.-]",
    )
    if not any(re.search(form, q) for form in forms):
        return False
    years = {int(y) for y in re.findall(r"\b(20\d\d)\b", q)}
    # Sin año en la frase ("hasta el 17 de diciembre"): vale si es de este año, el anterior o el siguiente.
    return day.year in years if years else abs(day.year - today().year) <= 1


def _parse_json(text: str) -> dict | None:
    match = re.search(r"\{.*\}", text or "", re.DOTALL)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except ValueError:
        return None
    return data if isinstance(data, dict) else None


def _as_date(value) -> date | None:
    try:
        return date.fromisoformat(str(value)) if value else None
    except ValueError:
        return None


EXTRACT_PROMPT = """Lees páginas oficiales de becas y ayudas. La ayuda es: "{name}" ({org}).
Último plazo que tenemos apuntado: {known}. Hoy es {today}.

Abajo está el texto de su página oficial. Busca el plazo para PEDIR esta ayuda en su convocatoria más reciente.
- Usa solo fechas que estén escritas en el texto. Si no hay un plazo claro para pedir esta ayuda, responde {{"encontrado": false}}.
- No lo confundas con plazos de alegaciones, recursos, listados, resoluciones o pagos.
- En "cita" copia EXACTAMENTE, sin cambiar ni una letra, la frase del texto donde aparece el plazo (máximo 300 caracteres).
- Si el texto solo dice cuándo termina, deja "abre" en null.
- En "novedad", una frase corta en español para Marcos (p. ej. "Ya está la convocatoria del curso 2027/2028").

Responde solo con JSON:
{{"encontrado": true, "abre": "AAAA-MM-DD" o null, "cierra": "AAAA-MM-DD" o null, "cita": "...", "novedad": "..."}}

Texto de la página:
{text}"""


def _known(aid: Aid) -> str:
    if aid.opens and aid.closes:
        return f"del {aid.opens.isoformat()} al {aid.closes.isoformat()}"
    if aid.closes:
        return f"hasta el {aid.closes.isoformat()}"
    return "ninguno"


def read_deadline(reply: str, text: str) -> tuple[date | None, date | None, str] | None:
    """(abre, cierra, novedad) si la respuesta de la IA se sostiene con el
    texto de la página; None si no hay plazo o no se puede comprobar."""
    data = _parse_json(reply)
    if not data or not data.get("encontrado"):
        return None
    opens, closes = _as_date(data.get("abre")), _as_date(data.get("cierra"))
    quote = str(data.get("cita") or "")
    if closes is None or not quote or _norm(quote) not in _norm(text):
        return None
    if not date_mentioned(quote, closes) or (opens and not date_mentioned(quote, opens)):
        return None
    if opens and opens > closes:
        return None
    note = re.sub(r"\s+", " ", str(data.get("novedad") or "")).strip()[:200]
    return opens, closes, note


def _ai_allowed(state: dict, day: date) -> bool:
    """Sin pasarse de AI_PER_DAY ni dejar a las noticias sin su consulta."""
    from app.services import news_service  # evita importar las noticias al cargar este módulo

    used = state.get("ai", {})
    if used.get("day") == day.isoformat() and used.get("n", 0) >= AI_PER_DAY:
        return False
    left = news_service.refreshes_left()
    return left is None or left > 0


def _count_ai(state: dict, day: date) -> None:
    used = state.get("ai", {})
    n = used.get("n", 0) if used.get("day") == day.isoformat() else 0
    state["ai"] = {"day": day.isoformat(), "n": n + 1}


def _human(day: date) -> str:
    return f"{day.day} de {MONTHS[day.month - 1]}"


async def check_one(session: Session, aid: Aid, llm: LLMClient | None, state: dict) -> str:
    """Revisa la página de una ayuda. Devuelve qué ha pasado (para las pruebas)."""
    now, day = now_utc(), today()
    try:
        response = await asyncio.to_thread(http_get, aid.watch_url)
        text = page_text(response.text)
    except httpx.HTTPError as exc:
        log.warning("Ayudas: no se pudo leer la página de «%s» (%s)", aid.name, _short_error(exc))
        _retry_tomorrow(aid, now)
        return "error"
    fingerprint = _fingerprint(text)
    if aid.page_hash == "":  # la primera vez solo se guarda cómo está (las fechas ya son buenas)
        aid.page_hash, aid.checked_at = fingerprint, now
        return "baseline"
    if aid.page_hash == fingerprint:
        aid.checked_at = now
        return "same"
    if llm is None:
        aid.page_hash, aid.checked_at = fingerprint, now
        return "no-ai"
    if not _ai_allowed(state, day):
        _retry_tomorrow(aid, now)  # mañana, con cupo
        return "no-quota"
    prompt = EXTRACT_PROMPT.format(
        name=aid.name, org=aid.org or "?", known=_known(aid), today=day.isoformat(), text=focus(text, aid.name)
    )
    _count_ai(state, day)
    try:
        message = await llm.complete([{"role": "user", "content": prompt}], [])
    except LLMError as exc:
        log.warning("Ayudas: la IA no pudo leer el plazo de «%s» (%s)", aid.name, exc)
        _retry_tomorrow(aid, now)
        return "ai-error"
    aid.page_hash, aid.checked_at = fingerprint, now
    found = read_deadline(message.get("content") or "", text)
    if found is None:
        return "nothing"
    opens, closes, note = found
    if (opens, closes) == (aid.opens, aid.closes):
        return "same-dates"
    if aid.closes and closes < aid.closes:
        return "older"  # la página aún enseña una convocatoria anterior
    aid.opens, aid.closes = opens, closes
    aid.changed_at, aid.change_note = now, note or "Plazo actualizado"
    if aid.status != "descartada" and not aid.review:
        when = f"del {_human(opens)} al {_human(closes)}" if opens else f"hasta el {_human(closes)}"
        _pending(state, f"{aid.name}: {aid.change_note.rstrip('.')} (plazo {when}).")
    return "updated"


def _retry_tomorrow(aid: Aid, now: datetime) -> None:
    """Que se vuelva a probar dentro de un día (ver `_due_for_check`)."""
    aid.checked_at = now if aid.page_hash == FORCE_AI else now - CHECK_EVERY + RETRY_AFTER


def _short_error(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        return f"respondió {exc.response.status_code}"
    return type(exc).__name__


def _due_for_check(session: Session) -> Aid | None:
    """La ayuda que más tiempo lleva sin revisar (si toca). Las que hay que
    leer con la IA (propuestas nuevas, convocatoria nueva) no esperan a la
    semana: basta con un día desde el último intento."""
    now = now_utc()
    query = (
        select(Aid)
        .where(Aid.watch_url != "", Aid.status != "descartada")
        .where(
            col(Aid.checked_at).is_(None)
            | (col(Aid.checked_at) <= now - CHECK_EVERY)
            | ((Aid.page_hash == FORCE_AI) & (col(Aid.checked_at) <= now - RETRY_AFTER))
        )
        .order_by(col(Aid.checked_at).is_not(None), col(Aid.checked_at))
    )
    return session.exec(query).first()


# ── Convocatorias nuevas: BOE, BOJA y páginas de la UMA ─────────────
_WANTED = re.compile(r"\b(becas?|ayudas?|subvenci\w*|bonos?|abonos?)\b", re.IGNORECASE)
_CALL = re.compile(r"convoca|extracto", re.IGNORECASE)
_NOT_FOR_HIM = re.compile(
    r"profesor|personal (docente|investigador|t[eé]cnico)|contrataci|oposici|plazas? de|concurso|empresas?|"
    r"entidades|asociaciones|ayuntamientos|corporaciones|centros docentes|concedidas|se resuelve|"
    r"correcci[oó]n de errores|investigaci|doctorado|predoctoral|postdoctoral|cooperativas|explotaciones|"
    r"agr[ií]col|ganader|pesquer|industria|pymes|aut[oó]nom[oa]s|federaciones|clubes|fundaciones|"
    r"modificaci[oó]n|desestim|deniega",
    re.IGNORECASE,
)


def interesting(title: str) -> bool:
    """Una convocatoria de becas o ayudas que podría ser para una persona
    (no para empresas, ayuntamientos, profesores…). La IA afina después."""
    return bool(_WANTED.search(title) and _CALL.search(title) and not _NOT_FOR_HIM.search(title))


def parse_boja(feed: str) -> list[dict]:
    items = []
    for href, title in re.findall(r'<a href="(https?://[^"]+\.html)">([^<]+)</a>', feed):
        title = html.unescape(re.sub(r"\s+", " ", title)).strip()
        if interesting(title):
            items.append({"key": href, "title": title, "url": href.replace("http://", "https://"), "source": "boja"})
    return items


def parse_boe(data: dict) -> list[dict]:
    items: list[dict] = []

    def walk(node) -> None:
        if isinstance(node, list):
            for child in node:
                walk(child)
        elif isinstance(node, dict):
            if "titulo" in node and "identificador" in node:
                title = re.sub(r"\s+", " ", str(node["titulo"])).strip()
                if interesting(title):
                    url = node.get("url_html") or f"https://www.boe.es/diario_boe/txt.php?id={node['identificador']}"
                    items.append({"key": node["identificador"], "title": title, "url": url, "source": "boe"})
                return
            for value in node.values():
                walk(value)

    try:
        diaries = data["data"]["sumario"]["diario"]
    except (KeyError, TypeError):
        return items
    for diary in diaries if isinstance(diaries, list) else [diaries]:
        sections = diary.get("seccion", []) if isinstance(diary, dict) else []
        for section in sections if isinstance(sections, list) else [sections]:
            if isinstance(section, dict) and section.get("codigo") in BOE_SECTIONS:
                walk(section)
    return items


def parse_listing(raw: str, base: str) -> list[dict]:
    """Los enlaces de una página de la UMA que llevan a una convocatoria."""
    items = []
    for href, label in re.findall(r'<a [^>]*href="([^"]+)"[^>]*>(.*?)</a>', raw, re.IGNORECASE | re.DOTALL):
        title = html.unescape(re.sub(r"<[^>]+>|\s+", " ", label)).strip()
        if href.startswith("/"):
            href = "https://www.uma.es" + href
        if not href.startswith("https://www.uma.es/") or "/info/" not in href or len(title) < 8:
            continue
        if "relaciones-internacionales" in base and not re.search(r"movilidad|erasmus|convocatoria", title, re.I):
            continue
        if re.search(r"contacto|estado de tramitaci|accesibilidad|cookies|protecci[oó]n de datos", title, re.I):
            continue
        items.append({"key": href, "title": title, "url": href, "source": "uma"})
    return items


def _remember(state: dict, found: list[dict], baseline: bool = False) -> int:
    """Apunta las que no se habían visto. Con `baseline` (la primera vez que
    se lee una página de la UMA) solo se apuntan como vistas."""
    seen = state.setdefault("seen", [])
    seen_set = set(seen)
    candidates = state.setdefault("candidates", [])
    added = 0
    for item in found:
        if item["key"] in seen_set:
            continue
        seen.append(item["key"])
        seen_set.add(item["key"])
        if not baseline:
            candidates.append(item | {"day": today().isoformat()})
            added += 1
    del seen[:-4000]  # que no crezca sin fin
    del candidates[:-150]
    return added


def scan_sources(state: dict, deadline: float) -> None:
    """Una vez al día: el BOJA (su canal trae los dos últimos días) y el BOE
    de los días que falten (hasta una semana). Una vez a la semana, las
    páginas de becas de la UMA."""
    day = today()
    if state.get("scan_day") != day.isoformat():
        try:
            _remember(state, parse_boja(http_get(BOJA_FEED).text))
        except httpx.HTTPError as exc:
            log.warning("Ayudas: no se pudo leer el BOJA (%s)", _short_error(exc))
        # Hasta ayer: el de hoy puede no estar aún a esa hora, y se daría por leído.
        last = _as_date(state.get("boe_day")) or day - timedelta(days=2)
        boe_day = max(last + timedelta(days=1), day - timedelta(days=7))
        while boe_day < day and time.monotonic() < deadline:
            try:
                _remember(state, parse_boe(http_get(BOE_SUMMARY.format(day=boe_day), json_api=True).json()))
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code != 404:  # los domingos no hay BOE
                    log.warning("Ayudas: no se pudo leer el BOE del %s (%s)", boe_day, _short_error(exc))
                    break
            except (httpx.HTTPError, ValueError) as exc:
                log.warning("Ayudas: no se pudo leer el BOE del %s (%s)", boe_day, _short_error(exc))
                break
            state["boe_day"] = boe_day.isoformat()
            boe_day += timedelta(days=1)
        state["scan_day"] = day.isoformat()
    last_uma = _as_date(state.get("uma_day"))
    if (last_uma is None or day - last_uma >= SUGGEST_EVERY) and time.monotonic() < deadline:
        known = state.setdefault("uma_known", [])
        for url in UMA_LISTINGS:
            try:
                found = parse_listing(http_get(url).text, url)
            except httpx.HTTPError as exc:
                log.warning("Ayudas: no se pudo leer %s (%s)", url, _short_error(exc))
                continue
            _remember(state, found, baseline=url not in known)
            if url not in known:
                known.append(url)
        state["uma_day"] = day.isoformat()


SUGGEST_PROMPT = """Ayudas para una persona en España. Su situación:
{profile}

Ya tiene en su lista estas ayudas (número: nombre):
{existing}

Estas son convocatorias nuevas publicadas en boletines oficiales y en la web de su universidad (número entre corchetes):
{candidates}

1. Elige como mucho {n} que esa persona pueda pedir de verdad (por edad, estudios, dónde vive, su universidad). \
Descarta las que sean para otras universidades, otras comunidades, otros niveles de estudios, empresas, \
investigadores o profesores, y las que ya estén en su lista.
2. Si alguna es la convocatoria nueva (otro curso, otro año) de una ayuda que YA está en su lista, no la propongas: \
ponla en "actualiza" con el número de esa ayuda.

Para cada propuesta escribe en español: nombre corto, organismo, categoría (becas, transporte, vivienda u otras), \
descripción (1-2 frases), cuantía (o "" si no se sabe) y requisitos (1 frase, o ""). Usa solo lo que dice el \
título; no inventes cifras ni fechas.

Responde solo con JSON:
{{"propuestas": [{{"id": 3, "nombre": "...", "organismo": "...", "categoria": "becas", "descripcion": "...", \
"cuantia": "", "requisitos": ""}}], "actualiza": [{{"id": 5, "ayuda": 12}}]}}
Si no hay ninguna, listas vacías."""


async def suggest(session: Session, llm: LLMClient | None, state: dict) -> int:
    """Una vez a la semana, la IA elige entre lo apuntado. Devuelve cuántas propone."""
    day = today()
    candidates = state.get("candidates", [])
    last = _as_date(state.get("suggest_day"))
    if not candidates or (last and day - last < SUGGEST_EVERY):
        return 0
    if llm is None:
        state["candidates"] = [c for c in candidates if c.get("day", "") >= (day - timedelta(days=30)).isoformat()]
        return 0
    if state.get("suggest_try") == day.isoformat() or not _ai_allowed(state, day):
        return 0
    state["suggest_try"] = day.isoformat()
    aids = list_aids(session)
    by_id = {a.id: a for a in aids}
    existing = "\n".join(f"{a.id}: {a.name} ({a.org})" for a in aids) or "(ninguna)"
    lines = "\n".join(f"[{i}] ({c['source'].upper()}) {c['title'][:300]}" for i, c in enumerate(candidates))
    prompt = SUGGEST_PROMPT.format(profile=get_profile(), existing=existing, candidates=lines, n=MAX_SUGGESTIONS)
    _count_ai(state, day)
    try:
        message = await llm.complete([{"role": "user", "content": prompt}], [])
    except LLMError as exc:
        log.warning("Ayudas: la IA no pudo elegir las propuestas de la semana (%s)", exc)
        return 0
    data = _parse_json(message.get("content") or "") or {}
    proposed = 0
    for entry in _entries(data.get("actualiza"), candidates):
        candidate, target = entry
        aid = by_id.get(target.get("ayuda")) if isinstance(target.get("ayuda"), int) else None
        if aid is not None and aid.watch_url != candidate["url"]:
            # La convocatoria nueva de una que ya está: se vigila esa página y se lee con la IA.
            aid.watch_url, aid.page_hash = candidate["url"], FORCE_AI
            session.add(aid)
    first = session.exec(select(func.min(Aid.position))).one() or 0.0
    for candidate, entry in _entries(data.get("propuestas"), candidates):
        if proposed >= MAX_SUGGESTIONS:
            break
        name = re.sub(r"\s+", " ", str(entry.get("nombre") or "")).strip()[:120]
        if not name:
            continue
        category = entry.get("categoria") if entry.get("categoria") in CATEGORIES else "otras"
        proposed += 1
        session.add(
            Aid(
                name=name,
                org=str(entry.get("organismo") or "")[:120],
                category=category,
                description=str(entry.get("descripcion") or candidate["title"])[:600],
                amount=str(entry.get("cuantia") or "")[:120],
                who=str(entry.get("requisitos") or "")[:300],
                url=candidate["url"],  # el enlace sale del boletín, nunca de la IA
                watch_url=candidate["url"],
                review=True,
                source=candidate["source"],
                page_hash=FORCE_AI,  # su plazo se busca en la próxima pasada
                position=first - proposed,
            )
        )
    session.commit()
    state["candidates"], state["suggest_day"] = [], day.isoformat()
    if proposed:
        _pending(state, f"Hay {proposed} {'ayuda nueva' if proposed == 1 else 'ayudas nuevas'} por revisar en Ayudas.")
        _notify()
    return proposed


def _entries(chosen, candidates: list[dict]):
    for entry in chosen if isinstance(chosen, list) else []:
        if isinstance(entry, dict) and isinstance(entry.get("id"), int) and 0 <= entry["id"] < len(candidates):
            yield candidates[entry["id"]], entry


# ── Avisos ──────────────────────────────────────────────────────────
def opening_notices(session: Session, state: dict) -> None:
    """Las que le interesan y acaban de abrir (una vez por convocatoria)."""
    day = today()
    for aid in session.exec(select(Aid).where(Aid.status == "interesa", Aid.review == False)):  # noqa: E712
        if aid.opens is None or aid.opens > day or (aid.closes and aid.closes < day) or aid.notified_open == aid.opens:
            continue
        until = f": hasta el {_human(aid.closes)}" if aid.closes else ""
        _pending(state, f"Ya puedes pedir {aid.name}{until}.")
        aid.notified_open = aid.opens
        session.add(aid)
    session.commit()


def flush_notice(session: Session, state: dict) -> bool:
    """Un solo aviso al día con todo lo pendiente (Marcos se agobia con más)."""
    now = now_local()
    lines = state.get("pending") or []
    if not lines or now.hour < NOTICE_HOUR or state.get("notice_day") == now.date().isoformat():
        return False
    notify_service.publish(session, "aids", "Ayudas", "\n".join(lines), now.date())
    state["pending"], state["notice_day"] = [], now.date().isoformat()
    return True


# ── Lo que hace el cron ─────────────────────────────────────────────
async def tick(llm: LLMClient | None, budget: float = 20.0) -> dict:
    """Una pasada: apuntar convocatorias nuevas, revisar UNA página, elegir
    propuestas (una vez a la semana) y el aviso del día. `budget` = segundos
    que puede tardar como mucho en empezar cosas nuevas (la función de
    Vercel se corta al minuto)."""
    deadline = time.monotonic() + budget
    state = _state()
    result: dict = {}
    with Session(engine) as session:
        ensure_defaults(session)
        await asyncio.to_thread(scan_sources, state, deadline)
        _save_state(state)
        if time.monotonic() < deadline:
            aid = _due_for_check(session)
            if aid is not None:
                result["checked"] = (aid.name, await check_one(session, aid, llm, state))
                session.add(aid)
                session.commit()
                _notify()
        if time.monotonic() < deadline:
            result["suggested"] = await suggest(session, llm, state)
        opening_notices(session, state)
        result["notice"] = flush_notice(session, state)
    _save_state(state)
    return result

