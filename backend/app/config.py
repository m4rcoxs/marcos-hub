import os
from functools import lru_cache
from zoneinfo import ZoneInfo

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuración leída de variables de entorno / .env.

    Los secretos (API key, contraseña de iCloud) solo viven aquí, en el
    servidor. El frontend nunca los ve.
    """

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_timezone: str = "Europe/Madrid"
    database_url: str = "sqlite:///./data/hub.db"
    cors_origins: list[str] = ["http://localhost:5173"]

    # En serverless (Vercel) no hay proceso siempre encendido: nada de bucles
    # en segundo plano, Telegram entra por webhook y los check-ins por cron.
    serverless: bool = bool(os.environ.get("VERCEL"))

    # Contraseña de acceso a la app. Vacía = sin login (solo en local;
    # en serverless la API se niega a responder sin ella).
    app_password: str = ""
    # Opcional: firma de las sesiones. Cambiarla cierra todas las sesiones.
    session_secret: str = ""

    # IA principal (la que ya había). Sigue valiendo tal cual: con
    # LLM_PROVIDER=gemini cuenta como la clave de Gemini.
    llm_provider: str = "gemini"
    llm_api_key: str = ""
    llm_model: str = "gemini-2.5-flash"
    # Una clave por proveedor: con las dos, el chat usa Groq y las noticias
    # Gemini, y cada uno hace de reserva del otro. Modelo vacío = el de siempre.
    gemini_api_key: str = ""
    gemini_model: str = ""
    # Consultas gratis de Gemini al día (Google no lo publica; con
    # gemini-2.5-flash eran 20 a finales de 2026). De aquí sale cuántas veces
    # se pueden actualizar a mano las noticias.
    gemini_daily_limit: int = 20
    groq_api_key: str = ""
    groq_model: str = ""
    # Modelo de Groq que pasa a texto las notas de voz de Telegram. Vacío = el de siempre.
    groq_transcribe_model: str = ""

    icloud_user: str = ""
    icloud_app_password: str = ""
    icloud_calendars: str = ""
    icloud_default_calendar: str = ""
    icloud_poll_seconds: int = 60
    # El calendario solo se muestra: ni la app ni la IA crean, cambian o
    # borran eventos (lo propio del HUB son las tareas).
    calendar_read_only: bool = True
    # Enlace de "Exportar calendario" del Campus Virtual (Moodle): de ahí salen
    # solas las entregas. Lleva una clave de Marcos: solo aquí, nunca en el código.
    campus_ical_url: str = ""

    telegram_bot_token: str = ""
    # Único chat al que el bot obedece y escribe (el tuyo).
    telegram_chat_id: str = ""
    # Con secreto, Telegram entra por webhook (/api/telegram/webhook) y no se
    # hace polling. Telegram lo reenvía en cada llamada y así se sabe que es él.
    telegram_webhook_secret: str = ""
    # Dirección de la web: va al final del check-in de la mañana y de /noticias.
    app_url: str = "https://marcos-hub-rho.vercel.app"
    # Horas locales HH:MM de los check-ins diarios. Vacío = desactivado.
    checkin_morning: str = "08:30"
    checkin_evening: str = "21:00"
    # Protege /api/cron/tick, que es quien dispara los check-ins en serverless.
    cron_secret: str = ""
    # Lo lleva el atajo del iPhone que manda los pasos de la app Salud (/api/health/steps).
    health_secret: str = ""

    @field_validator("llm_provider")
    @classmethod
    def _lower(cls, v: str) -> str:
        return v.strip().lower()

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.app_timezone)

    @property
    def icloud_enabled(self) -> bool:
        return bool(self.icloud_user and self.icloud_app_password)

    @property
    def icloud_calendar_names(self) -> list[str]:
        return [c.strip() for c in self.icloud_calendars.split(",") if c.strip()]

    @property
    def telegram_polling(self) -> bool:
        return bool(self.telegram_bot_token) and not self.serverless and not self.telegram_webhook_secret

    @property
    def sqlalchemy_url(self) -> str:
        """Acepta la URL tal cual la da Supabase (postgresql://…) y fija el driver."""
        url = self.database_url.strip()
        for prefix in ("postgresql://", "postgres://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix) :]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
