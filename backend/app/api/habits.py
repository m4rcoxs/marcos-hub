from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.db import get_session
from app.services import habit_service
from app.services.habit_service import HabitNotFound, HabitRuleError

router = APIRouter(prefix="/api/habits", tags=["habits"])

Color = Literal["orange", "green", "purple", "pink", "yellow"]
Ask = Literal["morning", "evening"]


class HabitOut(BaseModel):
    id: int
    name: str
    color: Color
    goal: int
    ask: Ask
    days: list[date]  # los cumplidos de la semana pedida
    streak: int


class SummaryOut(BaseModel):
    today: date
    week_start: date
    habits: list[HabitOut]
    mood: dict[date, int]
    mood_average: float | None


class DeletedHabit(BaseModel):
    name: str
    color: Color
    goal: int
    ask: Ask
    days: list[date]


class DeleteOut(SummaryOut):
    deleted: DeletedHabit


class HabitCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    color: Color = "green"
    goal: int = Field(default=7, ge=1, le=7)
    ask: Ask = "evening"
    days: list[date] = Field(default_factory=list, max_length=5000)


class HabitUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    color: Color | None = None
    goal: int | None = Field(default=None, ge=1, le=7)
    ask: Ask | None = None


class DayIn(BaseModel):
    done: bool


class MoodIn(BaseModel):
    value: int | None = Field(ge=1, le=5)


def _error(exc: Exception) -> HTTPException:
    return HTTPException(status_code=404 if isinstance(exc, HabitNotFound) else 400, detail=str(exc))


# Todas las rutas devuelven la semana que se está viendo (`week`, cualquier
# día de ella; sin él, la actual) ya recalculada.
@router.get("", response_model=SummaryOut)
def get_habits(week: date | None = None, session: Session = Depends(get_session)):
    return habit_service.summary(session, week)


@router.post("", response_model=SummaryOut, status_code=201)
def create_habit(body: HabitCreate, week: date | None = None, session: Session = Depends(get_session)):
    try:
        habit_service.create(session, body.name, body.color, body.goal, body.ask, body.days)
    except HabitRuleError as exc:
        raise _error(exc) from exc
    return habit_service.summary(session, week)


@router.patch("/{habit_id}", response_model=SummaryOut)
def update_habit(habit_id: int, body: HabitUpdate, week: date | None = None, session: Session = Depends(get_session)):
    # Ningún campo admite "borrarse": un null se ignora.
    changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    try:
        habit_service.update(session, habit_id, **changes)
    except (HabitNotFound, HabitRuleError) as exc:
        raise _error(exc) from exc
    return habit_service.summary(session, week)


@router.delete("/{habit_id}", response_model=DeleteOut)
def delete_habit(habit_id: int, week: date | None = None, session: Session = Depends(get_session)):
    """Además de la semana, devuelve el hábito borrado con todos sus días:
    con eso "Deshacer" lo vuelve a crear tal cual."""
    try:
        deleted = habit_service.delete(session, habit_id)
    except HabitNotFound as exc:
        raise _error(exc) from exc
    return {**habit_service.summary(session, week), "deleted": deleted}


@router.put("/{habit_id}/days/{day}", response_model=SummaryOut)
def set_day(habit_id: int, day: date, body: DayIn, week: date | None = None, session: Session = Depends(get_session)):
    try:
        habit_service.set_done(session, habit_id, day, body.done)
    except (HabitNotFound, HabitRuleError) as exc:
        raise _error(exc) from exc
    return habit_service.summary(session, week)


@router.put("/mood/{day}", response_model=SummaryOut)
def set_mood(day: date, body: MoodIn, week: date | None = None, session: Session = Depends(get_session)):
    try:
        habit_service.set_mood(session, day, body.value)
    except HabitRuleError as exc:
        raise _error(exc) from exc
    return habit_service.summary(session, week)
