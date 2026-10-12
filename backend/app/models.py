from datetime import date

from pydantic import NaiveDatetime
from sqlmodel import Field, SQLModel

from app.timeutil import now_utc


# Colores entre los que se puede elegir para una tarea. El azul no está: es
# el de los eventos del calendario de Apple.
TASK_COLORS = ("orange", "green", "purple", "pink", "yellow")
DEFAULT_COLOR = "orange"


class Task(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    title: str
    notes: str | None = None
    # due_date = fecha de ENTREGA (no se puede pasar). planned_date = día en
    # que Marcos piensa hacerla; el asistente la mueve, nunca más allá de la entrega.
    due_date: date | None = None
    planned_date: date | None = None
    # Color con el que su entrega se pinta en el calendario (ver TASK_COLORS).
    color: str = Field(default=DEFAULT_COLOR)
    # Fractional indexing: mover una tarea solo reescribe SU posición.
    position: float = Field(default=0.0, index=True)
    completed_at: NaiveDatetime | None = None
    archived: bool = Field(default=False, index=True)
    created_at: NaiveDatetime = Field(default_factory=now_utc)


class ChatLog(SQLModel, table=True):
    """Historial de conversación con el asistente por canal (p. ej. Telegram)."""

    id: int | None = Field(default=None, primary_key=True)
    channel: str = Field(index=True)
    role: str  # "user" | "assistant"
    content: str
    created_at: NaiveDatetime = Field(default_factory=now_utc)


class KeyValue(SQLModel, table=True):
    """Pequeños estados persistentes (p. ej. último check-in enviado)."""

    key: str = Field(primary_key=True)
    value: str = ""


class CalendarEvent(SQLModel, table=True):
    """Caché local de eventos (o almacén real si no hay iCloud).

    id = "<uid>|<inicio ISO>" para distinguir las instancias de un evento
    recurrente, que comparten UID.
    """

    id: str = Field(primary_key=True)
    uid: str = Field(index=True)
    source: str = "local"  # "local" | "icloud"
    calendar: str = ""
    title: str = ""
    start: NaiveDatetime = Field(index=True)  # UTC naive
    end: NaiveDatetime = Field(index=True)  # UTC naive
    all_day: bool = False
    location: str | None = None
    notes: str | None = None
    href: str | None = None  # URL CalDAV del recurso (.ics)
    recurring: bool = False
