from datetime import date, datetime

from typing import Literal

from pydantic import BaseModel, Field

# Debe coincidir con models.TASK_COLORS.
TaskColor = Literal["orange", "green", "purple", "pink", "yellow"]

# ── Tareas ──────────────────────────────────────────────────────────
class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    notes: str | None = None
    due_date: date | None = None
    planned_date: date | None = None
    color: TaskColor | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=500)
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
    planned_date: date | None
    color: str
    in_progress: bool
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
    role: str  # "user" | "assistant"
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1)
