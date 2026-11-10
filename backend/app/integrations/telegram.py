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
from datetime import date, datetime, timedelta

import httpx
from sqlalchemy import delete
from sqlmodel import Session, col, select

from app.agent import checkin
from app.agent.llm import LLMClient
from app.agent.prompts import build_system_prompt, human_day
from app.agent.runner import MAX_HISTORY, run_agent
from app.agent.tools import ToolExecutor
from app.config import Settings
from app.db import engine
from app.integrations import speech
from app.kv import kv_get, kv_set
from app.models import ChatLog, Habit
from app.services import habit_service, news_service, task_service
from app.services.calendar_service import CalendarService
from app.services.habit_service import HabitNotFound, HabitRuleError
from app.timeutil import now_local, now_utc

log = logging.getLogger(__name__)

CHANNEL = "telegram"
POLL_SECONDS = 30
MESSAGE_LIMIT = 4000  # Telegram corta en 4096
# Si el servidor arranca tarde, el check-in aún se envía dentro de este margen.
CHECKIN_GRACE = timedelta(hours=2)

NO_LLM = "La IA no está configurada todavía: falta LLM_API_KEY en la configuración del servidor."
HELP = (
    "Soy el asistente de tu HUB. Escríbeme o mándame una nota de voz para gestionar "
    "tareas, suscripciones y notas, o usa los botones de abajo:\n\n"
    "☀️ Hoy – check-in de la mañana ahora\n🌙 Resumen – check-in de la noche ahora\n"
    "📰 Noticias – los titulares de hoy\n\n"
    "Los domingos por la noche te mando el resumen de la semana; pídelo cuando "
    "quieras con /semana. Con /tareas ves de un vistazo todo lo pendiente."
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
    {"command": "tareas", "description": "Tus tareas y entregas pendientes"},
    {"command": "noticias", "description": "Los titulares de hoy"},
    {"command": "ayuda", "description": "Qué puedo hacer"},
]
COMMANDS_VERSION = "3"
COMMANDS_KEY = "telegram.commands_version"

# Lo que Telegram envía al bot: mensajes y los toques en botones de un mensaje
# (los de hábitos y energía). Si cambia, el cron vuelve a configurar el webhook.
ALLOWED_UPDATES = ["message", "callback_query"]
UPDATES_KEY = "telegram.allowed_updates"

# Notas de voz: se pasan a texto (Whisper de Groq) y se contestan como un
# mensaje escrito. En el historial van con la marca, para que la IA sepa que
# puede haber palabras mal entendidas.
MAX_VOICE_SECONDS = 300
VOICE_MARK = "🎙️ "
HEARD_LIMIT = 300  # lo entendido que se le enseña antes de la respuesta

# Botones de energía bajo el check-in de la mañana: 1 = sin ganas de nada, 5 = enérgico.
MOOD_EMOJI = {1: "😩", 2: "😕", 3: "😐", 4: "🙂", 5: "⚡️"}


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

    async def send(self, text: str, chat_id: str | None = None, markup: dict | None = None) -> None:
        """`markup` = botones pegados al mensaje (los de hábitos); sin él, los
        fijos de debajo del cuadro de escribir."""
        target = chat_id or self.chat_id
        chunks = [text[start : start + MESSAGE_LIMIT] for start in range(0, len(text), MESSAGE_LIMIT)]
        for i, chunk in enumerate(chunks):
            params = {"chat_id": target, "text": chunk}
            # Los botones van en los mensajes a Marcos (Telegram los recuerda).
            if target == self.chat_id and i == len(chunks) - 1:
                params["reply_markup"] = markup or KEYBOARD
            await self._call("sendMessage", **params)

    async def ensure_commands(self) -> bool:
        """Registra el menú de comandos en Telegram si aún no está al día.
        Se llama en cada vuelta del cron; solo habla con Telegram al cambiar."""
        if await asyncio.to_thread(kv_get, COMMANDS_KEY) == COMMANDS_VERSION:
            return False
        await self._call("setMyCommands", commands=COMMANDS)
        await asyncio.to_thread(kv_set, COMMANDS_KEY, COMMANDS_VERSION)
        return True

    async def ensure_updates(self) -> bool:
        """Que el webhook reciba también los toques en los botones de hábitos.
        Se configuró al principio solo para mensajes; esto lo amplía una vez,
        con la misma dirección y el mismo secreto, sin que Marcos haga nada."""
        wanted = ",".join(ALLOWED_UPDATES)
        if await asyncio.to_thread(kv_get, UPDATES_KEY) == wanted:
            return False
        info = await self._call("getWebhookInfo")
        current = info.get("allowed_updates")  # sin él, Telegram lo envía casi todo
        if info.get("url") and current is not None and not set(ALLOWED_UPDATES) <= set(current):
            await self._call(
                "setWebhook",
                url=info["url"],
                secret_token=self._settings.telegram_webhook_secret,
                allowed_updates=ALLOWED_UPDATES,
            )
        await asyncio.to_thread(kv_set, UPDATES_KEY, wanted)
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
                params = {"timeout": POLL_SECONDS, "allowed_updates": ALLOWED_UPDATES}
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
                await self.send_checkin(checkin.kind_for(kind, now.date()), habits=kind)
                await asyncio.to_thread(kv_set, key, today)
                sent.append(kind)
                await asyncio.to_thread(prune_log)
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
        if "callback_query" in update:
            await self.handle_button(update["callback_query"])
            return
        message = update.get("message") or {}
        text = (message.get("text") or "").strip()
        voice = message.get("voice") or message.get("audio")  # nota de voz o archivo de audio
        sender = str((message.get("chat") or {}).get("id", ""))
        if not (text or voice) or not sender:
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
        if voice:
            await self.handle_voice(voice)
            return

        text = BUTTONS.get(text, text)  # un botón equivale a su comando
        command = text.split()[0].split("@")[0].lower()
        if command in ("/start", "/help", "/ayuda"):
            await self.send(HELP)
        elif command == "/hoy":
            await self.send_checkin("morning", habits="morning")
        elif command == "/resumen":
            await self.send_checkin("evening", habits="evening")
        elif command == "/semana":
            await self.send_checkin("weekly")
        elif command == "/noticias":
            await self.send(await asyncio.to_thread(_news_reply) + self._web_link())
        elif command == "/tareas":
            await self.send(await asyncio.to_thread(_tasks_reply))
        else:
            await asyncio.to_thread(_log_add, "user", text)
            await self._reply(await asyncio.to_thread(_log_recent))

    async def send_checkin(self, kind: str, habits: str | None = None) -> None:
        """`habits` = "morning" o "evening": después del check-in llega el
        mensaje con los botones de los hábitos de ese momento (y, por la
        mañana, los de la energía)."""
        facts, fallback = await asyncio.to_thread(self._compose, kind)
        text = None
        if self._llm is not None:
            instruction = checkin.INSTRUCTION[kind].format(facts=facts)
            text = await self._ask([{"role": "user", "content": instruction}])
        text = text or fallback
        if kind == "morning":
            # Solo el de la mañana: el de la noche ya es largo de por sí.
            text += self._web_link()
        await self.send(text)
        await asyncio.to_thread(_log_add, "user", checkin.TRIGGER[kind])
        await asyncio.to_thread(_log_add, "assistant", text)
        if habits:
            # El check-in ya ha salido: si fallan los botones, que no se dé por
            # no enviado (el cron lo repetiría entero a los diez minutos).
            try:
                prompt = await asyncio.to_thread(habit_prompt, habits, now_local().date())
                if prompt:
                    await self.send(prompt[0], markup=prompt[1])
            except Exception:  # noqa: BLE001
                log.exception("Telegram: no se pudieron enviar los botones de hábitos")

    async def handle_button(self, query: dict) -> None:
        """Un toque en los botones de hábitos o de energía: lo apunta, pone el
        ✅ en el botón y lo deja en el historial para que la IA lo sepa."""
        message = query.get("message") or {}
        sender = str((message.get("chat") or {}).get("id", ""))
        if not self.chat_id or sender != self.chat_id:
            return
        note, low = None, False
        try:
            notice, note, low = await asyncio.to_thread(apply_button, query.get("data") or "")
        except HabitNotFound:
            notice = "Ese hábito ya no existe."
        except HabitRuleError as exc:
            notice = str(exc)
        except ValueError:
            notice = "Ese botón ya no vale."
        try:
            # Sin esto Telegram deja el botón "cargando" unos segundos.
            await self._call("answerCallbackQuery", callback_query_id=query.get("id"), text=notice)
        except TelegramError:
            pass  # el toque llegó tarde ("query is too old"): el ✅ se pone igual
        try:
            markup = await asyncio.to_thread(refresh_markup, message.get("reply_markup") or {})
            await self._call(
                "editMessageReplyMarkup", chat_id=sender, message_id=message.get("message_id"), reply_markup=markup
            )
        except TelegramError:
            pass  # p. ej. "message is not modified" si no ha cambiado nada
        if note:
            await asyncio.to_thread(_log_add, "user", note)
        if low:
            # Día flojo: que la IA le conteste con lo que tiene hoy delante.
            if self._llm is not None:
                await self._reply(await asyncio.to_thread(_log_recent))
            else:
                await self.send(LOW_MOOD)

    async def handle_voice(self, voice: dict) -> None:
        """Una nota de voz: se pasa a texto y se contesta como si la hubiera
        escrito. La respuesta empieza por lo que se ha entendido, para que
        Marcos vea si algo se oyó mal."""
        if self._llm is None:
            await self.send(NO_LLM)
            return
        if (voice.get("duration") or 0) > MAX_VOICE_SECONDS:
            await self.send(f"Ese audio es muy largo: mándame uno de menos de {MAX_VOICE_SECONDS // 60} minutos.")
            return
        await self._typing()
        try:
            audio, filename = await self._download(voice)
            text = await speech.transcribe(self._settings, audio, filename)
        except (TelegramError, speech.SpeechError) as exc:
            log.error("Telegram: no se pudo pasar a texto un audio: %s", exc)
            await self.send(f"⚠️ No he podido escuchar el audio ({exc}). ¿Me lo escribes?")
            return
        if not text:
            await self.send("No he entendido nada en el audio. ¿Me lo repites o me lo escribes?")
            return
        await asyncio.to_thread(_log_add, "user", VOICE_MARK + text)
        await self._reply(await asyncio.to_thread(_log_recent), heard=text)

    async def _download(self, voice: dict) -> tuple[bytes, str]:
        """(contenido, nombre con su extensión) de un audio que ha mandado Marcos."""
        info = await self._call("getFile", file_id=voice.get("file_id"))
        path = info.get("file_path") or ""
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
                response = await client.get(f"https://api.telegram.org/file/bot{self._token}/{path}")
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise TelegramError(str(exc).replace(self._token, "<token>")) from None
        # Las notas de voz llegan como .oga (Ogg/Opus), que Groq solo reconoce como .ogg.
        name = voice.get("file_name") or path.rsplit("/", 1)[-1] or "audio.ogg"
        if name.endswith(".oga") or "." not in name:
            name = name.rsplit(".", 1)[0] + ".ogg"
        return response.content, name

    async def _typing(self) -> None:
        try:
            await self._call("sendChatAction", chat_id=self.chat_id, action="typing")
        except TelegramError:
            pass

    async def _reply(self, history: list[dict], heard: str | None = None) -> None:
        """`heard` = lo entendido en una nota de voz: va delante de la respuesta."""
        if self._llm is None:
            await self.send(NO_LLM)
            return
        await self._typing()
        text = await self._ask(history)
        if text is None:
            # El fallo no se guarda en el historial: no es parte de la conversación.
            await self.send(f"⚠️ {self.last_error or 'No he podido responder ahora mismo.'}")
            return
        await asyncio.to_thread(_log_add, "assistant", text)
        if heard:
            shown = heard if len(heard) <= HEARD_LIMIT else heard[:HEARD_LIMIT].rsplit(" ", 1)[0] + "…"
            text = f"🎙️ «{shown}»\n\n{text}"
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

    def _web_link(self) -> str:
        url = self._settings.app_url.strip()
        return f"\n\n🔗 Abre el HUB: {url}" if url else ""

    def _system_prompt(self) -> str:
        with Session(engine) as session:
            return build_system_prompt(session, self._calendar, channel=CHANNEL)

    def _compose(self, kind: str) -> tuple[str, str]:
        with Session(engine) as session:
            return checkin.compose(kind, session, self._calendar)


# ── Botones de hábitos y energía ───────────────────────────────────
# Cada botón lleva su acción y su día: "h:<id hábito>:<día>" o "m:<1-5>:<día>".
# Así, tocar mañana un botón del mensaje de hoy sigue apuntándolo en hoy.
LOW_MOOD = "Vaya, día flojo. Si quieres, dime y muevo algo de hoy a otro día para que vayas más ligero."


def habit_prompt(when: str, day: date) -> tuple[str, dict] | None:
    """(texto, botones) del mensaje que sigue al check-in de `when`: los
    hábitos que se preguntan entonces y, por la mañana, la energía."""
    stamp = day.isoformat()
    with Session(engine) as session:
        habits = [h for h in habit_service.list_habits(session) if h.ask == when]
        rows = [[_button(session, f"h:{h.id}:{stamp}")] for h in habits]
        if when == "morning":
            rows.append([_button(session, f"m:{value}:{stamp}") for value in MOOD_EMOJI])
    if not rows:
        return None
    if when == "morning":
        lines = ["Antes de empezar el día:"]
        if len(habits) == 1:
            lines.append(f"• Toca «{habits[0].name}» si es que sí.")
        elif habits:
            lines.append("• Toca los hábitos que ya hayas cumplido.")
        lines.append("• ¿Cómo vas de energía? Del 1 (no tengo ganas de nada) al 5 (enérgico).")
        text = "\n".join(lines)
    else:
        text = "⭕️ ¿Qué hábitos has cumplido hoy? Toca para marcarlos."
    return text, {"inline_keyboard": rows}


def _parse(data: str) -> tuple[str, int, date]:
    kind, value, day = data.split(":")
    if kind not in ("h", "m"):
        raise ValueError(data)
    return kind, int(value), date.fromisoformat(day)


def _button(session: Session, data: str) -> dict:
    kind, value, day = _parse(data)
    if kind == "h":
        habit = session.get(Habit, value)
        if habit is None:
            text = "Hábito borrado"
        else:
            text = ("✅ " if habit_service.is_done(session, value, day) else "⬜️ ") + habit.name
    else:
        text = "✅ " + str(value) if habit_service.mood_of(session, day) == value else f"{value} {MOOD_EMOJI[value]}"
    return {"text": text, "callback_data": data}


def refresh_markup(markup: dict) -> dict:
    """Los mismos botones del mensaje con su estado actual (✅ o no)."""
    with Session(engine) as session:
        return {
            "inline_keyboard": [
                [_button(session, b["callback_data"]) if b.get("callback_data") else b for b in row]
                for row in markup.get("inline_keyboard") or []
            ]
        }


def apply_button(data: str) -> tuple[str, str | None, bool]:
    """Apunta lo pulsado. Devuelve (aviso corto para Telegram, nota para el
    historial o None si no cambia nada, si la energía acaba de bajar a 1-2 hoy)."""
    kind, value, day = _parse(data)
    today = habit_service.today()
    when = "" if day == today else f" ({human_day(day, today)})"
    with Session(engine) as session:
        if kind == "h":
            habit = session.get(Habit, value)
            if habit is None:
                raise HabitNotFound(str(value))
            done = not habit_service.is_done(session, value, day)
            habit_service.set_done(session, value, day, done)
            if done:
                return f"✅ {habit.name}", f"(he marcado en los botones{when}: {habit.name} ✅)", False
            return f"{habit.name}: desmarcado", f"(he desmarcado{when}: {habit.name})", False
        before = habit_service.mood_of(session, day)
        habit_service.set_mood(session, day, value)
    label = habit_service.MOOD_LABELS[value]
    if before == value:
        return f"Energía: {value} de 5", None, False
    low = value <= 2 and (before is None or before > 2) and day == today
    return f"Energía: {value} de 5", f"(mi energía{when}: {value} de 5, {label})", low


def _news_reply() -> str:
    """Respuesta a /noticias: los titulares del último resumen guardado."""
    digest = news_service.load_digest()
    items = (digest or {}).get("items") or []
    if not items:
        return "Aún no hay noticias: se preparan cada mañana a la hora del check-in."
    when = "de hoy" if digest.get("date") == now_local().date().isoformat() else "más recientes"
    text = f"📰 Titulares {when}:\n" + "\n".join(f"• {item['title']}" for item in items)
    if digest.get("field"):
        text += "\n\n🛡️ Ciberseguridad e IA:\n" + "\n".join(
            f"• {item['title']} ({item['source']})" for item in digest["field"]
        )
    return text


def _tasks_reply() -> str:
    """Respuesta a /tareas: lo pendiente tal cual está apuntado, sin pasar por
    la IA (sale al momento y no gasta su cuota). Primero las entregas, por
    fecha, con las vencidas marcadas; luego las tareas en su orden."""
    today = now_local().date()
    with Session(engine) as session:
        tasks = task_service.list_tasks(session)
    if not tasks:
        return "No tienes nada pendiente. 🎉"
    lines: list[str] = []
    deliveries = sorted((t for t in tasks if t.due_date), key=lambda t: t.due_date)
    if deliveries:
        lines.append("📦 Entregas:")
        for task in deliveries:
            mark = "🔴" if task.due_date < today else "•"
            lines.append(f"{mark} {task.title} — {human_day(task.due_date, today)}")
    others = [t for t in tasks if not t.due_date]
    if others:
        lines += ([""] if lines else []) + ["✅ Tareas:"]
        for task in others:
            extra = [human_day(task.planned_date, today)] if task.planned_date else []
            if task.in_progress:
                extra.append("en progreso")
            lines.append(f"• {task.title}" + (f" — {', '.join(extra)}" if extra else ""))
    return "\n".join(lines)


# ── Persistencia ───────────────────────────────────────────────────
LOG_KEEP = timedelta(days=30)  # la IA solo lee los últimos mensajes: lo viejo sobra


def _log_add(role: str, content: str) -> None:
    with Session(engine) as session:
        session.add(ChatLog(channel=CHANNEL, role=role, content=content))
        session.commit()


def prune_log() -> None:
    """Borra la conversación de hace más de un mes, para que la tabla no
    crezca sin fin. Se llama tras cada check-in automático."""
    with Session(engine) as session:
        session.execute(delete(ChatLog).where(col(ChatLog.created_at) < now_utc() - LOG_KEEP))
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
