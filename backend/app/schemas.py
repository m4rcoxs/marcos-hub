from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

# Nombres y títulos: sin espacios a los lados y nunca vacíos ("   " no vale).
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]

# Debe coincidir con models.TASK_COLORS.
TaskColor = Literal["orange", "green", "purple", "pink", "yellow"]

# ── Tareas ──────────────────────────────────────────────────────────
class TaskCreate(BaseModel):
    title: Title
    notes: str | None = None
    due_date: date | None = None
    planned_date: date | None = None
    color: TaskColor | None = None
    parent_id: int | None = None  # para crearla como subtarea


class TaskUpdate(BaseModel):
    title: Title | None = None
    notes: str | None = None
    due_date: date | None = None
    planned_date: date | None = None
    color: TaskColor | None = None
    in_progress: bool | None = None
    completed: bool | None = None


class TaskMove(BaseModel):
    """Nueva posición indicada por los vecinos tras el drag-and-drop."""

    prev_id: int | None = None
    next_id: int | None = None


class TaskOut(BaseModel):
    id: int
    title: str
    notes: str | None
    due_date: date | None
    due_time: str | None = None
    planned_date: date | None
    color: str
    in_progress: bool
    parent_id: int | None = None
    position: float
    completed_at: datetime | None
    archived: bool


# ── Calendario ──────────────────────────────────────────────────────
class EventCreate(BaseModel):
    title: str = Field(min_length=1)
    start: datetime
    end: datetime | None = None
    all_day: bool = False
    location: str | None = None
    notes: str | None = None
    calendar: str | None = None


class EventUpdate(BaseModel):
    title: str | None = None
    start: datetime | None = None
    end: datetime | None = None
    location: str | None = None
    notes: str | None = None


class EventOut(BaseModel):
    id: str
    calendar: str
    title: str
    start: datetime  # con zona horaria local
    end: datetime
    all_day: bool
    location: str | None
    notes: str | None
    recurring: bool
    source: str


# ── Chat ────────────────────────────────────────────────────────────
class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)


class ChatRequest(BaseModel):
    # El agente solo usa los últimos (MAX_HISTORY); el resto sobra.
    messages: list[ChatMessage] = Field(min_length=1, max_length=60)
