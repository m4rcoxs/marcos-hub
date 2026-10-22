"""Bot de Telegram: el mismo agente que la barra de la web, pero por chat,
y además escribe él primero en los check-ins diarios.

Dos formas de funcionar con el mismo código:
- Serverless (producción): Telegram llama a /api/telegram/webhook por cada
  mensaje y un cron llama a /api/cron/tick para los check-ins.
- Local: long polling (getUpdates) y un bucle que mira la hora, sin URL pública.

Solo obedece y escribe al chat configurado en TELEGRAM_CHAT_ID.
"""

import asyncio
import logging
from datetime import datetime, timedelta

import httpx
from sqlmodel import Session, col, select

from app.agent import checkin
from app.agent.llm import LLMClient
from app.agent.prompts import build_system_prompt
from app.agent.runner import MAX_HISTORY, run_agent
from app.agent.tools import ToolExecutor
from app.config import Settings
from app.db import engine
from app.kv import kv_get, kv_set
from app.models import ChatLog
from app.services import news_service
from app.services.calendar_service import CalendarService
from app.timeutil import now_local

log = logging.getLogger(__name__)

CHANNEL = "telegram"
POLL_SECONDS = 30
MESSAGE_LIMIT = 4000  # Telegram corta en 4096
# Si el servidor arranca tarde, el check-in aún se envía dentro de este margen.
CHECKIN_GRACE = timedelta(hours=2)

NO_LLM = "La IA no está configurada todavía: falta LLM_API_KEY en la configuración del servidor."
HELP = (
    "Soy el asistente de tu HUB. Escríbeme con normalidad para gestionar tareas, "
    "suscripciones y notas, o usa los botones de abajo:\n\n"
    "☀️ Hoy – check-in de la mañana ahora\n🌙 Resumen – check-in de la noche ahora\n"
    "📰 Noticias – los titulares de hoy\n\n"
    "Los domingos por la noche te mando el resumen de la semana; pídelo cuando "
    "quieras con /semana."
)

# Botones fijos bajo el cuadro de escribir: un toque y se ejecuta el comando.
# Escribir sigue funcionando igual (el teclado se puede plegar).
BUTTONS = {"☀️ Hoy": "/hoy", "🌙 Resumen": "/resumen", "📰 Noticias": "/noticias"}
KEYBOARD = {
    "keyboard": [[{"text": label} for label in BUTTONS]],
    "resize_keyboard": True,
    "is_persistent": True,
    "input_field_placeholder": "Escribe o pulsa un botón",
}

# El menú "/" de Telegram (botón Menú junto al cuadro de escribir). Sube la
# versión al cambiar la lista: el cron la vuelve a enviar a Telegram.
COMMANDS = [
    {"command": "hoy", "description": "Check-in de la mañana: lo que tienes hoy"},
    {"command": "resumen", "description": "Check-in de la noche: cómo ha ido el día"},
    {"command": "semana", "description": "Resumen de la semana y lo que viene"},
    {"command": "noticias", "description": "Los titulares de hoy"},
    {"command": "ayuda", "description": "Qué puedo hacer"},
]
COMMANDS_VERSION = "2"
COMMANDS_KEY = "telegram.commands_version"


class TelegramError(Exception):
    pass


class TelegramBot:
    def __init__(self, settings: Settings, llm: LLMClient | None, calendar: CalendarService) -> None:
        self._settings = settings
        self._llm = llm
        self._calendar = calendar
        self._token = settings.telegram_bot_token
        self.last_error: str | None = None

    @property
    def chat_id(self) -> str:
        return self._settings.telegram_chat_id.strip()

    # ── API de Telegram ────────────────────────────────────────────
    async def _call(self, method: str, **params):
        try:
            # Un cliente por llamada (ver nota en agent/llm.py).
            async with httpx.AsyncClient(
                base_url=f"https://api.telegram.org/bot{self._token}",
                timeout=httpx.Timeout(POLL_SECONDS + 15.0, connect=10.0),
            ) as client:
                response = await client.post(f"/{method}", json=params)
            data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            # El token va en la URL: que nunca acabe en un log.
            raise TelegramError(str(exc).replace(self._token, "<token>")) from None
        if not data.get("ok"):
            raise TelegramError(f"{data.get('error_code')}: {data.get('description')}")
        return data["result"]

    async def send(self, text: str, chat_id: str | None = None) -> None:
        target = chat_id or self.chat_id
        chunks = [text[start : start + MESSAGE_LIMIT] for start in range(0, len(text), MESSAGE_LIMIT)]
        for i, chunk in enumerate(chunks):
            params = {"chat_id": target, "text": chunk}
            # Los botones van en los mensajes a Marcos (Telegram los recuerda).
            if target == self.chat_id and i == len(chunks) - 1:
                params["reply_markup"] = KEYBOARD
            await self._call("sendMessage", **params)

    async def ensure_commands(self) -> bool:
        """Registra el menú de comandos en Telegram si aún no está al día.
        Se llama en cada vuelta del cron; solo habla con Telegram al cambiar."""
        if await asyncio.to_thread(kv_get, COMMANDS_KEY) == COMMANDS_VERSION:
            return False
        await self._call("setMyCommands", commands=COMMANDS)
        await asyncio.to_thread(kv_set, COMMANDS_KEY, COMMANDS_VERSION)
        return True

    # ── Bucles (solo en local) ─────────────────────────────────────
    async def run(self) -> None:
        try:
            await self.ensure_commands()
        except TelegramError as exc:
            log.error("Telegram: no se pudo registrar el menú de comandos: %s", exc)
        await asyncio.gather(self._poll_loop(), self._checkin_loop())

    async def _poll_loop(self) -> None:
        offset: int | None = None
        while True:
            try:
                params = {"timeout": POLL_SECONDS, "allowed_updates": ["message"]}
                if offset is not None:
                    params["offset"] = offset
                updates = await self._call("getUpdates", **params)
                self.last_error = None
            except TelegramError as exc:
                self.last_error = str(exc)
                if str(exc).startswith("409"):
                    log.error(
                        "Telegram: el bot tiene un webhook activo (u otro programa leyendo "
                        "mensajes). Quita el webhook con el método deleteWebhook de la API "
                        "del bot para que el HUB pueda recibirlos."
                    )
                else:
                    log.error("Telegram: %s", exc)
                await asyncio.sleep(15)
                continue

            for update in updates:
                offset = update["update_id"] + 1
                try:
                    await self.handle_update(update)
                except Exception:  # noqa: BLE001  (un mensaje raro no tumba el bot)
                    log.exception("Telegram: error procesando un mensaje")

    async def _checkin_loop(self) -> None:
        while True:
            await asyncio.sleep(30)
            await self.run_due_checkins()

    async def run_due_checkins(self) -> list[str]:
        """Envía los check-ins cuya hora ha llegado y aún no han salido hoy.
        Es idempotente: se puede llamar cada pocos minutos."""
        sent: list[str] = []
        if not self.chat_id:
            return sent
        now = now_local()
        for kind in checkin.KINDS:
            scheduled = self._scheduled(kind, now)
            if scheduled is None or not (scheduled <= now < scheduled + CHECKIN_GRACE):
                continue
            key = f"checkin.{kind}"
            today = now.date().isoformat()
            if await asyncio.to_thread(kv_get, key) == today:
                continue
            try:
                await self.send_checkin(checkin.kind_for(kind, now.date()))
                await asyncio.to_thread(kv_set, key, today)
                sent.append(kind)
            except Exception as exc:  # noqa: BLE001  (se reintenta en la siguiente vuelta)
                log.error("Telegram: no se pudo enviar el check-in (%s): %s", kind, exc)
        return sent

    def _scheduled(self, kind: str, now: datetime) -> datetime | None:
        raw = getattr(self._settings, f"checkin_{kind}").strip()
        if not raw:
            return None
        try:
            hour, minute = (int(part) for part in raw.split(":"))
            return now.replace(hour=hour, minute=minute, second=0, microsecond=0)
        except ValueError:
            log.error("Hora de check-in inválida (%s): usa HH:MM", raw)
            return None

    # ── Mensajes ───────────────────────────────────────────────────
    async def handle_update(self, update: dict) -> None:
        message = update.get("message") or {}
        text = (message.get("text") or "").strip()
        sender = str((message.get("chat") or {}).get("id", ""))
        if not text or not sender:
            return

        if not self.chat_id:
            await self.send(
                f"Tu chat id es {sender}.\nPon TELEGRAM_CHAT_ID={sender} en la configuración "
                "del servidor (variables de entorno o backend/.env) y reinícialo o vuelve a "
                "desplegar para activar el asistente.",
                chat_id=sender,
            )
            return
        if sender != self.chat_id:
            log.warning("Telegram: mensaje ignorado de un chat no autorizado (%s)", sender)
            return

        text = BUTTONS.get(text, text)  # un botón equivale a su comando
        command = text.split()[0].split("@")[0].lower()
        if command in ("/start", "/help", "/ayuda"):
            await self.send(HELP)
        elif command == "/hoy":
            await self.send_checkin("morning")
        elif command == "/resumen":
            await self.send_checkin("evening")
        elif command == "/semana":
            await self.send_checkin("weekly")
        elif command == "/noticias":
            await self.send(await asyncio.to_thread(_news_reply))
        else:
            await asyncio.to_thread(_log_add, "user", text)
            await self._reply(await asyncio.to_thread(_log_recent))

    async def send_checkin(self, kind: str) -> None:
        facts, fallback = await asyncio.to_thread(self._compose, kind)
        text = None
        if self._llm is not None:
            instruction = checkin.INSTRUCTION[kind].format(facts=facts)
            text = await self._ask([{"role": "user", "content": instruction}])
        text = text or fallback
        if kind == "morning":
            text += await asyncio.to_thread(_headlines)
        await self.send(text)
        await asyncio.to_thread(_log_add, "user", checkin.TRIGGER[kind])
        await asyncio.to_thread(_log_add, "assistant", text)

    async def _reply(self, history: list[dict]) -> None:
        if self._llm is None:
            await self.send(NO_LLM)
            return
        try:
            await self._call("sendChatAction", chat_id=self.chat_id, action="typing")
        except TelegramError:
            pass
        text = await self._ask(history)
        if text is None:
            # El fallo no se guarda en el historial: no es parte de la conversación.
            await self.send(f"⚠️ {self.last_error or 'No he podido responder ahora mismo.'}")
            return
        await asyncio.to_thread(_log_add, "assistant", text)
        await self.send(text)

    async def _ask(self, history: list[dict]) -> str | None:
        """Ejecuta el agente y devuelve su respuesta final (None si falla;
        el motivo queda en ``last_error``)."""
        system_prompt = await asyncio.to_thread(self._system_prompt)
        async for event in run_agent(self._llm, ToolExecutor(self._calendar), system_prompt, history):
            if event["type"] == "message":
                return event["content"] or None
            if event["type"] == "error":
                self.last_error = event["message"]
                log.error("Telegram: el agente falló: %s", event["message"])
                return None
        return None

    def _system_prompt(self) -> str:
        with Session(engine) as session:
            return build_system_prompt(session, self._calendar, channel=CHANNEL)

    def _compose(self, kind: str) -> tuple[str, str]:
        with Session(engine) as session:
            return checkin.compose(kind, session, self._calendar)


def _news_reply() -> str:
    """Respuesta a /noticias: los titulares del último resumen guardado."""
    digest = news_service.load_digest()
    items = (digest or {}).get("items") or []
    if not items:
        return "Aún no hay noticias: se preparan cada mañana a la hora del check-in."
    when = "de hoy" if digest.get("date") == now_local().date().isoformat() else "más recientes"
    return f"📰 Titulares {when}:\n" + "\n".join(f"• {item['title']}" for item in items)


def _headlines() -> str:
    """Los titulares de hoy, para el final del check-in de la mañana (solo
    los titulares: el resumen y el enlace están en la web)."""
    items = news_service.todays_headlines()
    if not items:
        return ""
    return "\n\n📰 Titulares de hoy:\n" + "\n".join(f"• {item['title']}" for item in items)


# ── Persistencia ───────────────────────────────────────────────────
def _log_add(role: str, content: str) -> None:
    with Session(engine) as session:
        session.add(ChatLog(channel=CHANNEL, role=role, content=content))
        session.commit()


def _log_recent() -> list[dict]:
    with Session(engine) as session:
        rows = session.exec(
            select(ChatLog)
            .where(ChatLog.channel == CHANNEL)
            .order_by(col(ChatLog.id).desc())
            .limit(MAX_HISTORY)
        ).all()
    # Los proveedores esperan que la conversación empiece por el usuario y que
    # los turnos se alternen. Si quedaron mensajes seguidos del mismo lado
    # (p. ej. varios sin respuesta porque la IA falló), se funden en uno.
    history: list[dict] = []
    for row in reversed(rows):
        if not history and row.role != "user":
            continue
        if history and history[-1]["role"] == row.role:
            history[-1]["content"] += "\n" + row.content
        else:
            history.append({"role": row.role, "content": row.content})
    return history
