"""Avisos del HUB: el plan de la mañana y el resumen del domingo.

Cada aviso se guarda (el panel de avisos de la web los enseña todos) y se
manda como notificación a cada dispositivo que la haya activado (Web Push:
en el iPhone, con el HUB añadido a la pantalla de inicio).

Las claves VAPID (las que firman las notificaciones) se crean solas la
primera vez y se guardan en `kv`: Marcos no tiene que configurar nada.
"""

import base64
import json
import logging
from datetime import date, datetime, timezone

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlmodel import Session, col, delete, func, select

from app.config import get_settings
from app.event_bus import bus
from app.kv import kv_get, kv_set
from app.models import Notice, PushSubscription

log = logging.getLogger(__name__)

VAPID_KEY = "push.vapid"
PUSH_BODY_LIMIT = 1500  # la notificación lleva como mucho esto (el panel, el texto entero)
GONE = {404, 410}  # el dispositivo ya no acepta avisos: se olvida


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def vapid_keys() -> tuple[str, str]:
    """(privada, pública) en base64url. Se crean la primera vez que hacen falta."""
    stored = kv_get(VAPID_KEY)
    if stored:
        keys = json.loads(stored)
        return keys["private"], keys["public"]
    key = ec.generate_private_key(ec.SECP256R1())
    private = _b64(
        key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    )
    public = _b64(key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))
    kv_set(VAPID_KEY, json.dumps({"private": private, "public": public}))
    return private, public


def public_key() -> str:
    return vapid_keys()[1]


# ── Dispositivos ────────────────────────────────────────────────────
def subscribe(session: Session, endpoint: str, p256dh: str, auth: str) -> PushSubscription:
    sub = session.exec(select(PushSubscription).where(PushSubscription.endpoint == endpoint)).first()
    if sub is None:
        sub = PushSubscription(endpoint=endpoint, p256dh=p256dh, auth=auth)
    else:  # el navegador renovó sus claves
        sub.p256dh, sub.auth = p256dh, auth
    session.add(sub)
    session.commit()
    session.refresh(sub)
    return sub


def unsubscribe(session: Session, endpoint: str) -> None:
    session.execute(delete(PushSubscription).where(col(PushSubscription.endpoint) == endpoint))
    session.commit()


def device_count(session: Session) -> int:
    return session.exec(select(func.count()).select_from(PushSubscription)).one()


def _send(sub: PushSubscription, payload: dict) -> bool:
    """Manda una notificación a un dispositivo. False si ya no existe."""
    from pywebpush import WebPushException, webpush  # tarda en importarse: solo cuando hace falta

    private, _ = vapid_keys()
    try:
        webpush(
            {"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
            json.dumps(payload, ensure_ascii=False),
            vapid_private_key=private,
            # Apple exige un contacto: la dirección de la web vale.
            vapid_claims={"sub": get_settings().app_url.strip() or "https://marcos-hub-rho.vercel.app"},
            ttl=12 * 3600,  # si el móvil está apagado, el aviso espera hasta 12 horas
            timeout=10,
        )
    except WebPushException as exc:
        status = getattr(exc.response, "status_code", None)
        if status in GONE:
            return False
        log.error("Avisos: no se pudo enviar a un dispositivo (%s): %s", status, exc)
    except Exception as exc:  # noqa: BLE001  (un dispositivo con problemas no frena a los demás)
        log.error("Avisos: no se pudo enviar a un dispositivo: %s", exc)
    return True


def push(session: Session, payload: dict, only: PushSubscription | None = None) -> int:
    """Manda `payload` (title, body, url) a todos los dispositivos (o a `only`).
    Devuelve a cuántos ha llegado; los que ya no existen se borran."""
    subs = [only] if only else list(session.exec(select(PushSubscription)))
    sent = 0
    for sub in subs:
        if _send(sub, payload):
            sent += 1
        else:
            session.delete(sub)
    session.commit()
    return sent


# ── Avisos ──────────────────────────────────────────────────────────
def publish(session: Session, kind: str, title: str, body: str, day: date) -> Notice:
    """Guarda el aviso y lo manda a los dispositivos."""
    notice = Notice(kind=kind, title=title, body=body, day=day)
    session.add(notice)
    session.commit()
    session.refresh(notice)
    text = body if len(body) <= PUSH_BODY_LIMIT else body[:PUSH_BODY_LIMIT].rsplit(" ", 1)[0] + "…"
    push(session, {"title": title, "body": text, "url": "/?avisos", "tag": f"hub-{kind}"})
    bus.publish("notices.changed")
    return notice


def notice_out(notice: Notice) -> dict:
    return {
        "id": notice.id,
        "kind": notice.kind,
        "title": notice.title,
        "body": notice.body,
        "day": notice.day.isoformat(),
        "read": notice.read,
        # Sin zona horaria en la BD (UTC): se marca para que el navegador la ponga en hora local.
        "created_at": notice.created_at.isoformat() + "Z",
    }


def summary(session: Session, limit: int = 50) -> dict:
    notices = session.exec(select(Notice).order_by(col(Notice.created_at).desc(), col(Notice.id).desc()).limit(limit))
    unread = session.exec(select(func.count()).select_from(Notice).where(Notice.read == False)).one()  # noqa: E712
    return {"items": [notice_out(n) for n in notices], "unread": unread}


def remove(session: Session, notice_id: int) -> bool:
    """Quitar un aviso del panel (el ✓ de cada uno). Los avisos no caducan:
    se quedan hasta que Marcos los quita."""
    notice = session.get(Notice, notice_id)
    if not notice:
        return False
    session.delete(notice)
    session.commit()
    bus.publish("notices.changed")
    return True


def restore(session: Session, kind: str, title: str, body: str, day: date, read: bool, created_at: datetime) -> None:
    """"Deshacer" tras quitar un aviso: vuelve igual, en su sitio, y sin
    mandarse otra vez al móvil."""
    if created_at.tzinfo:
        created_at = created_at.astimezone(timezone.utc).replace(tzinfo=None)
    session.add(Notice(kind=kind, title=title, body=body, day=day, read=read, created_at=created_at))
    session.commit()
    bus.publish("notices.changed")


def mark_all_read(session: Session) -> None:
    for notice in session.exec(select(Notice).where(Notice.read == False)):  # noqa: E712
        notice.read = True
        session.add(notice)
    session.commit()
    bus.publish("notices.changed")
