"""Login de un solo usuario: una contraseña (APP_PASSWORD) y una cookie de
sesión firmada.

Cada login crea una fila en `authsession` y la cookie lleva su id firmado
(`<caduca>.<id>.<firma>`): así se puede cerrar una sesión de verdad (al
salir, o "Cerrar sesión en los demás dispositivos" en Ajustes) y no solo
borrar la cookie de un navegador. La firma es la misma que comprueba el
portero de Vercel (`middleware.ts`) antes de entregar la web: si cambias
cómo se firma aquí, cámbialo también allí.

Una segunda cookie (`hub_device`, dura años) reconoce el navegador: si
entra uno que nunca había entrado, sale un aviso en la campana."""

import asyncio
import hashlib
import hmac
import re
import secrets
import time
from datetime import timedelta
from urllib.parse import unquote

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlmodel import Session, col, select

from app.config import Settings, get_settings
from app.db import engine
from app.kv import kv_get, kv_set
from app.models import AuthSession
from app.timeutil import now_local, now_utc

router = APIRouter(prefix="/api/auth", tags=["auth"])

COOKIE = "hub_session"
DEVICE_COOKIE = "hub_device"
SESSION_SECONDS = 30 * 24 * 3600
DEVICE_SECONDS = 2 * 365 * 24 * 3600
TOUCH_EVERY = timedelta(hours=1)  # cada cuánto se apunta el "último uso" (no en cada petición)
_ID = re.compile(r"^[0-9a-f]{32}$")
# Contraseñas probadas a ciegas: la espera de 1 s no frena peticiones en
# paralelo (en Vercel cada una va en su instancia), así que se cuentan en la
# base de datos. Pasado el límite, esa conexión espera a que acabe la ventana.
MAX_FAILS = 10
FAIL_WINDOW = 15 * 60


def _key(settings: Settings) -> bytes:
    # Derivada de la contraseña: cambiarla invalida las sesiones abiertas.
    seed = f"hub-session|{settings.session_secret}|{settings.app_password}"
    return hashlib.sha256(seed.encode()).digest()


def _sign(settings: Settings, payload: str) -> str:
    return hmac.new(_key(settings), payload.encode(), hashlib.sha256).hexdigest()


def make_token(settings: Settings, session_id: str, expires: int) -> str:
    payload = f"{expires}.{session_id}"
    return f"{payload}.{_sign(settings, payload)}"


def read_token(settings: Settings, token: str | None) -> str | None:
    """El id de sesión si la cookie es auténtica y no ha caducado."""
    try:
        raw_expires, session_id, signature = (token or "").split(".")
        expires = int(raw_expires)
    except ValueError:
        return None
    if expires <= time.time() or not _ID.match(session_id):
        return None
    if not hmac.compare_digest(signature, _sign(settings, f"{raw_expires}.{session_id}")):
        return None
    return session_id


def _legacy_token_ok(settings: Settings, token: str | None) -> bool:
    """Las cookies de antes de las sesiones (`<caduca>.<firma>`) ya no abren
    nada, pero al volver a entrar dicen que ese navegador ya era de Marcos."""
    try:
        raw_expires, signature = (token or "").split(".")
        expires = int(raw_expires)
    except ValueError:
        return False
    return expires > time.time() and hmac.compare_digest(signature, _sign(settings, raw_expires))


def _active(session: Session, session_id: str) -> AuthSession | None:
    row = session.get(AuthSession, session_id)
    if not row or row.revoked or row.expires_at <= now_utc():
        return None
    return row


def current_session(request: Request) -> str | None:
    """El id de la sesión abierta de esta petición (None si no hay)."""
    settings = get_settings()
    session_id = read_token(settings, request.cookies.get(COOKIE))
    if not session_id:
        return None
    with Session(engine) as session:
        row = _active(session, session_id)
        if not row:
            return None
        now = now_utc()
        if now - row.last_seen > TOUCH_EVERY:
            row.last_seen = now
            session.add(row)
            session.commit()
    return session_id


def is_authenticated(request: Request) -> bool:
    settings = get_settings()
    if not settings.app_password:
        return not settings.serverless
    return current_session(request) is not None


def require_login(request: Request) -> None:
    """Dependencia de todas las rutas privadas."""
    settings = get_settings()
    if not settings.app_password and settings.serverless:
        # Publicada en internet y sin contraseña: mejor no responder.
        raise HTTPException(503, "Falta configurar APP_PASSWORD en el servidor.")
    if not is_authenticated(request):
        raise HTTPException(401, "Inicia sesión")


def bearer_ok(request: Request, secret: str) -> bool:
    """Para llamadas de máquina a máquina (cron)."""
    header = request.headers.get("authorization", "")
    return bool(secret) and hmac.compare_digest(header, f"Bearer {secret}")


class LoginBody(BaseModel):
    password: str = Field(max_length=500)
    # Lo que solo sabe el navegador: un iPad dice ser un Mac salvo por la
    # pantalla táctil, y la app instalada no se distingue de Safari.
    touch: bool = False
    standalone: bool = False


def _client_ip(request: Request) -> str:
    # En Vercel, x-forwarded-for lo pone su proxy con la IP real del cliente.
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return forwarded or (request.client.host if request.client else "desconocida")


def _fails(ip: str) -> tuple[int, float]:
    """(fallos, desde cuándo) de esa IP en la ventana actual."""
    raw = kv_get(f"login.fails.{ip}") or ""
    try:
        count, since = raw.split("|")
        if time.time() - float(since) < FAIL_WINDOW:
            return int(count), float(since)
    except ValueError:
        pass
    return 0, time.time()


def device_name(user_agent: str, touch: bool = False, standalone: bool = False) -> str:
    """"iPhone · Safari", "iPad · app del HUB", "Windows · Edge"…"""
    ua = user_agent or ""
    if "iPhone" in ua:
        system = "iPhone"
    elif "iPad" in ua or ("Macintosh" in ua and touch):
        system = "iPad"
    elif "Android" in ua:
        system = "Android"
    elif "Windows" in ua:
        system = "Windows"
    elif "Macintosh" in ua:
        system = "Mac"
    elif "Linux" in ua:
        system = "Linux"
    else:
        system = "Dispositivo desconocido"
    if standalone:
        browser = "app del HUB"
    elif "Edg" in ua:
        browser = "Edge"
    elif "OPR" in ua or "Opera" in ua:
        browser = "Opera"
    elif "Firefox" in ua or "FxiOS" in ua:
        browser = "Firefox"
    elif "Chrome" in ua or "CriOS" in ua:
        browser = "Chrome"
    elif "Safari" in ua:
        browser = "Safari"
    else:
        browser = ""
    return f"{system} · {browser}" if browser else system


COUNTRIES = {"ES": "España", "PT": "Portugal", "FR": "Francia", "GB": "Reino Unido", "US": "Estados Unidos"}


def _place(request: Request) -> str:
    """Ciudad y país de la IP (las cabeceras que añade Vercel; en local, nada)."""
    city = unquote(request.headers.get("x-vercel-ip-city", "")).strip()
    country = request.headers.get("x-vercel-ip-country", "").strip().upper()
    country = COUNTRIES.get(country, country)
    return ", ".join(part for part in (city, country) if part)[:80]


def _open_session(request: Request, body: LoginBody, known_before: bool) -> tuple[str, str, int]:
    """Crea la sesión. Devuelve (id de sesión, id de dispositivo, caducidad).
    Si el navegador no había entrado nunca, avisa en la campana."""
    from app.services import notify_service  # aquí: notify_service importa cosas de la app

    device_id = request.cookies.get(DEVICE_COOKIE, "")
    if not _ID.match(device_id):
        device_id = secrets.token_hex(16)
    expires = int(time.time()) + SESSION_SECONDS
    row = AuthSession(
        id=secrets.token_hex(16),
        device_id=device_id,
        device=device_name(request.headers.get("user-agent", ""), body.touch, body.standalone),
        place=_place(request),
        expires_at=now_utc() + timedelta(seconds=SESSION_SECONDS),
    )
    with Session(engine) as session:
        known = known_before or session.exec(
            select(AuthSession.id).where(AuthSession.device_id == device_id).limit(1)
        ).first() is not None
        session.add(row)
        session.commit()
        if not known:
            where = f" en {row.place}" if row.place else ""
            notify_service.publish(
                session,
                "login",
                "🔐 Nuevo inicio de sesión",
                f"Se ha entrado en el HUB desde un dispositivo nuevo: {row.device}{where}.\n"
                "Si has sido tú, no hace falta hacer nada. Si no, ve a Ajustes → Sesiones, "
                "pulsa «Cerrar las demás sesiones» y cambia la contraseña.",
                now_local().date(),
            )
        return row.id, device_id, expires


@router.get("/me")
def me(request: Request):
    return {
        "required": bool(get_settings().app_password),
        "authenticated": is_authenticated(request),
    }


@router.post("/login")
async def login(body: LoginBody, request: Request, response: Response):
    settings = get_settings()
    if not settings.app_password:
        raise HTTPException(400, "El login no está activado (APP_PASSWORD vacío).")
    ip = _client_ip(request)
    count, since = await asyncio.to_thread(_fails, ip)
    if count >= MAX_FAILS:
        raise HTTPException(429, "Demasiados intentos. Espera un cuarto de hora y vuelve a probar.")
    if not hmac.compare_digest(body.password.encode(), settings.app_password.encode()):
        await asyncio.to_thread(kv_set, f"login.fails.{ip}", f"{count + 1}|{since}")
        await asyncio.sleep(1)  # frena los intentos a ciegas
        raise HTTPException(401, "Contraseña incorrecta")
    if count:
        await asyncio.to_thread(kv_set, f"login.fails.{ip}", "")
    known = _legacy_token_ok(settings, request.cookies.get(COOKIE))
    session_id, device_id, expires = await asyncio.to_thread(_open_session, request, body, known)
    secure = settings.serverless or request.url.scheme == "https"
    response.set_cookie(
        COOKIE, make_token(settings, session_id, expires), max_age=SESSION_SECONDS,
        httponly=True, secure=secure, samesite="lax",
    )
    response.set_cookie(
        DEVICE_COOKIE, device_id, max_age=DEVICE_SECONDS, httponly=True, secure=secure, samesite="lax"
    )
    return {"authenticated": True}


@router.post("/logout")
def logout(request: Request, response: Response):
    """Cierra esta sesión en el servidor (la cookie robada ya no valdría)."""
    session_id = read_token(get_settings(), request.cookies.get(COOKIE))
    if session_id:
        with Session(engine) as session:
            row = session.get(AuthSession, session_id)
            if row and not row.revoked:
                row.revoked = True
                session.add(row)
                session.commit()
    response.delete_cookie(COOKIE)
    return {"authenticated": False}


# ── Sesiones abiertas (Ajustes) ─────────────────────────────────────
class SessionOut(BaseModel):
    device: str
    place: str
    created_at: str
    last_seen: str
    current: bool


def _utc(value) -> str:
    return value.isoformat() + "Z"  # en la BD van en UTC sin zona


def _sessions(current: str | None) -> list[dict]:
    with Session(engine) as session:
        rows = session.exec(
            select(AuthSession)
            .where(AuthSession.revoked == False, AuthSession.expires_at > now_utc())  # noqa: E712
            .order_by(col(AuthSession.last_seen).desc())
        ).all()
        out = [
            {
                "device": r.device,
                "place": r.place,
                "created_at": _utc(r.created_at),
                "last_seen": _utc(r.last_seen),
                "current": r.id == current,
            }
            for r in rows
        ]
    return sorted(out, key=lambda s: not s["current"])  # este dispositivo, el primero


@router.get("/sessions", response_model=list[SessionOut], dependencies=[Depends(require_login)])
def list_sessions(request: Request):
    return _sessions(current_session(request))


@router.post("/sessions/close-others", response_model=list[SessionOut], dependencies=[Depends(require_login)])
def close_other_sessions(request: Request):
    """"Cerrar sesión en los demás dispositivos": todas menos esta."""
    current = current_session(request)
    with Session(engine) as session:
        for row in session.exec(select(AuthSession).where(AuthSession.revoked == False)):  # noqa: E712
            if row.id != current:
                row.revoked = True
                session.add(row)
        session.commit()
    return _sessions(current)
