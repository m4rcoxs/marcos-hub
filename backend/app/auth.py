"""Login de un solo usuario: una contraseña (APP_PASSWORD) y una cookie de
sesión firmada. No hay tabla de usuarios ni estado en el servidor."""

import asyncio
import hashlib
import hmac
import time

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from app.config import Settings, get_settings

router = APIRouter(prefix="/api/auth", tags=["auth"])

COOKIE = "hub_session"
SESSION_SECONDS = 30 * 24 * 3600


def _key(settings: Settings) -> bytes:
    # Derivada de la contraseña: cambiarla invalida las sesiones abiertas.
    seed = f"hub-session|{settings.session_secret}|{settings.app_password}"
    return hashlib.sha256(seed.encode()).digest()


def _sign(settings: Settings, expires: int) -> str:
    return hmac.new(_key(settings), str(expires).encode(), hashlib.sha256).hexdigest()


def make_token(settings: Settings) -> str:
    expires = int(time.time()) + SESSION_SECONDS
    return f"{expires}.{_sign(settings, expires)}"


def valid_token(settings: Settings, token: str | None) -> bool:
    try:
        raw_expires, signature = (token or "").split(".", 1)
        expires = int(raw_expires)
    except ValueError:
        return False
    return expires > time.time() and hmac.compare_digest(signature, _sign(settings, expires))


def is_authenticated(request: Request) -> bool:
    settings = get_settings()
    if not settings.app_password:
        return not settings.serverless
    return valid_token(settings, request.cookies.get(COOKIE))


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
    password: str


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
    if not hmac.compare_digest(body.password.encode(), settings.app_password.encode()):
        await asyncio.sleep(1)  # frena los intentos a ciegas
        raise HTTPException(401, "Contraseña incorrecta")
    response.set_cookie(
        COOKIE,
        make_token(settings),
        max_age=SESSION_SECONDS,
        httponly=True,
        secure=settings.serverless or request.url.scheme == "https",
        samesite="lax",
    )
    return {"authenticated": True}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE)
    return {"authenticated": False}
