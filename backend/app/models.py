from datetime import date

from pydantic import NaiveDatetime
from sqlalchemy import JSON, Column, UniqueConstraint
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
    # Hora límite de la entrega ("23:59"); de momento solo la traen las del Campus Virtual.
    due_time: str | None = None
    planned_date: date | None = None
    # Color con el que su entrega se pinta en el calendario (ver TASK_COLORS).
    color: str = Field(default=DEFAULT_COLOR)
    # Columna "En progreso" del Centro de tareas (sin completar todavía).
    in_progress: bool = Field(default=False)
    # Subtarea de otra tarea (Centro de tareas: "Sistemas operativos" →
    # "Estudiar", "Hacer ejercicios"). Solo un nivel, y nunca de una entrega.
    parent_id: int | None = Field(default=None, index=True)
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


class Subject(SQLModel, table=True):
    """Asignatura de la sección Escolar."""

    id: int | None = Field(default=None, primary_key=True)
    name: str
    # Cómo sale la nota final: "average" = media de los exámenes;
    # "weighted" = cada examen pesa lo que diga su `weight`.
    mode: str = "average"
    position: float = Field(default=0.0, index=True)
    created_at: NaiveDatetime = Field(default_factory=now_utc)


class Exam(SQLModel, table=True):
    """Examen (o cualquier prueba con nota) de una asignatura."""

    id: int | None = Field(default=None, primary_key=True)
    subject_id: int = Field(foreign_key="subject.id", index=True)
    name: str = ""
    grade: float | None = None  # sobre 10; None = aún sin nota
    weight: float | None = None  # % de la nota final (solo en modo "weighted")
    position: float = Field(default=0.0, index=True)


class Subscription(SQLModel, table=True):
    """Suscripción de pago (Netflix, Spotify…): cuánto cuesta y cada cuánto."""

    id: int | None = Field(default=None, primary_key=True)
    name: str
    amount: float = 0.0  # en euros, por cada `period`
    period: str = "month"  # "month" | "year"
    position: float = Field(default=0.0, index=True)
    created_at: NaiveDatetime = Field(default_factory=now_utc)


class Habit(SQLModel, table=True):
    """Hábito de la sección Hábitos: un anillo que se cierra al cumplirlo
    `goal` días de la semana."""

    id: int | None = Field(default=None, primary_key=True)
    name: str
    color: str = Field(default=DEFAULT_COLOR)  # uno de TASK_COLORS
    goal: int = 7  # días a la semana para cerrar el anillo (1-7)
    # En qué check-in de Telegram se pregunta: "morning" (p. ej. el sueño,
    # que se sabe al despertar) o "evening" (lo que se hace durante el día).
    ask: str = "evening"
    position: float = Field(default=0.0, index=True)
    created_at: NaiveDatetime = Field(default_factory=now_utc)


class HabitCheck(SQLModel, table=True):
    """Un día en que se cumplió un hábito. Si no hay fila, no se cumplió."""

    __table_args__ = (UniqueConstraint("habit_id", "day"),)

    id: int | None = Field(default=None, primary_key=True)
    habit_id: int = Field(foreign_key="habit.id", index=True)
    day: date = Field(index=True)


class Notice(SQLModel, table=True):
    """Un aviso del HUB (el plan de la mañana, el resumen del domingo): sale
    en el panel de avisos de la web y llega al móvil como notificación."""

    id: int | None = Field(default=None, primary_key=True)
    kind: str  # "morning" | "weekly"
    title: str
    body: str
    day: date  # el día al que se refiere (para los botones de hábitos de ese día)
    read: bool = False
    created_at: NaiveDatetime = Field(default_factory=now_utc, index=True)


class PushSubscription(SQLModel, table=True):
    """Un dispositivo (navegador o app instalada) que ha activado los avisos."""

    id: int | None = Field(default=None, primary_key=True)
    endpoint: str = Field(unique=True)
    p256dh: str
    auth: str
    created_at: NaiveDatetime = Field(default_factory=now_utc)


class StepDay(SQLModel, table=True):
    """Los pasos de un día según la app Salud del iPhone (los manda un atajo,
    varias veces al día: se guarda el mayor)."""

    day: date = Field(primary_key=True)
    steps: int = 0


class Mood(SQLModel, table=True):
    """Cómo está Marcos de energía y ánimo ese día: 1 = sin ganas de nada,
    5 = enérgico."""

    day: date = Field(primary_key=True)
    value: int


class Project(SQLModel, table=True):
    """Proyecto personal: su ficha con progreso, enlace principal y lo que
    haga falta tener a mano (más enlaces, correos, teléfonos, datos). No
    lo ve el asistente ni Telegram: Marcos lo quiere solo en la web."""

    id: int | None = Field(default=None, primary_key=True)
    name: str
    description: str = ""
    status: str = "active"  # "active" | "paused" | "done"
    progress: int = 0  # 0-100
    color: str = Field(default=DEFAULT_COLOR)  # uno de TASK_COLORS o "#rrggbb"
    url: str = ""  # enlace principal
    # [{"id", "kind": link|email|phone|text, "label", "value"}], en su orden.
    items: list[dict] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    position: float = Field(default=0.0, index=True)
    created_at: NaiveDatetime = Field(default_factory=now_utc)
    updated_at: NaiveDatetime = Field(default_factory=now_utc)


class Aid(SQLModel, table=True):
    """Una ayuda que Marcos puede pedir (beca, abono de transporte, ayuda
    al alquiler…), con su plazo. Las fechas salen siempre de la web oficial:
    las de la lista inicial las comprobó Claude, y cada semana el servidor
    vuelve a leer `watch_url` y, si ha cambiado, la IA saca de ella el plazo
    nuevo (solo si la frase con la fecha está de verdad en la página).
    Las propuestas (`review`) vienen del BOE, del BOJA y de las páginas de
    becas de la UMA: Marcos las acepta o las descarta."""

    id: int | None = Field(default=None, primary_key=True)
    name: str
    org: str = ""  # quién la da: "Ministerio de Educación", "UMA"…
    category: str = "becas"  # "becas" | "transporte" | "vivienda" | "otras"
    description: str = ""
    amount: str = ""  # "Hasta 1.200 €": texto, cada ayuda lo dice a su manera
    who: str = ""  # requisitos, en corto
    url: str = ""  # dónde se pide o se lee entera
    watch_url: str = ""  # la página que se revisa cada semana ("" = ninguna)
    # Último plazo conocido (puede ser el del año pasado: entonces sale como
    # cerrado y "vuelve hacia…"). Sin fechas y sin `always_open` = sin fecha aún.
    opens: date | None = None
    closes: date | None = None
    always_open: bool = False  # se pide cuando quieras (abonos, carné joven)
    note: str = ""  # lo que no cabe en las fechas: "Se aplica sola al matricularte"
    # "" | "interesa" | "pedida" | "concedida" | "descartada" (= no me toca: va a Ocultas)
    status: str = ""
    review: bool = Field(default=False, index=True)  # propuesta nueva, sin aceptar aún
    source: str = "catalog"  # "catalog" | "manual" | "boe" | "boja" | "uma"
    task_id: int | None = None  # la entrega creada con "Apuntar el plazo"
    page_hash: str = ""  # huella de lo que decía `watch_url` la última vez
    checked_at: NaiveDatetime | None = None
    changed_at: NaiveDatetime | None = None  # cuándo la revisión cambió el plazo
    change_note: str = ""  # qué cambió, en una frase
    notified_open: date | None = None  # el `opens` del que ya se avisó
    position: float = Field(default=0.0, index=True)
    created_at: NaiveDatetime = Field(default_factory=now_utc)


class AuthSession(SQLModel, table=True):
    """Una sesión abierta (un navegador o la app de un dispositivo). La
    cookie lleva su `id` firmado: cerrarla aquí la invalida al momento.
    Las cerradas se quedan (`revoked`) para reconocer el dispositivo si
    vuelve a entrar y no avisar de él como nuevo."""

    id: str = Field(primary_key=True)
    device_id: str = Field(index=True)  # cookie aparte, dura años: identifica el navegador
    device: str  # "iPhone · Safari", "Windows · Edge"…
    place: str = ""  # ciudad y país, según Vercel
    created_at: NaiveDatetime = Field(default_factory=now_utc)
    last_seen: NaiveDatetime = Field(default_factory=now_utc)
    expires_at: NaiveDatetime
    revoked: bool = False


class ErrorLog(SQLModel, table=True):
    """Un fallo (Ajustes → Errores): del servidor, de un servicio de fuera
    (un periódico, la IA, iCloud, Telegram…) o de la web en un dispositivo.
    Los repetidos son la misma fila con `count`; resolverlo la esconde hasta
    que vuelva a pasar."""

    id: int | None = Field(default=None, primary_key=True)
    fingerprint: str = Field(index=True)
    origin: str  # "servidor" | "web"
    area: str  # "Noticias", "IA", "Hábitos", "Web · iPhone · Safari"…
    level: str  # "error" | "aviso"
    message: str
    detail: str = ""  # traza, para arreglarlo
    count: int = 1
    first_seen: NaiveDatetime = Field(default_factory=now_utc)
    last_seen: NaiveDatetime = Field(default_factory=now_utc, index=True)
    resolved: bool = False
