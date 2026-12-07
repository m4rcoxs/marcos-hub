from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.db import get_session
from app.schemas import Name
from app.services import habit_service
from app.services.habit_service import HabitNotFound, HabitRuleError

router = APIRouter(prefix="/api/habits", tags=["habits"])

Color = Literal["orange", "green", "purple", "pink", "yellow"]
Ask = Literal["morning", "evening", "health"]  # health = lo marcan los pasos del iPhone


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
    steps: dict[date, int]  # pasos de cada día de la semana (los que han llegado del iPhone)
    steps_goal: int


class DeletedHabit(BaseModel):
    name: str
    color: Color
    goal: int
    ask: Ask
    days: list[date]


class DeleteOut(SummaryOut):
    deleted: DeletedHabit


class HabitCreate(BaseModel):
    name: Name
    color: Color = "green"
    goal: int = Field(default=7, ge=1, le=7)
    ask: Ask = "evening"
    days: list[date] = Field(default_factory=list, max_length=5000)


class HabitUpdate(BaseModel):
    name: Name | None = None
    color: Color | None = None
    goal: int | None = Field(default=None, ge=1, le=7)
    ask: Ask | None = None


class DayIn(BaseModel):
    done: bool


def _error(exc: Exception) -> HTTPException:
    return HTTPException(status_code=404 if isinstance(exc, HabitNotFound) else 400, detail=str(exc))


# Todas las rutas devuelven la semana que se está viendo (`week`, cualquier
# día de ella; sin él, la actual) ya recalculada.
@router.get("", response_model=SummaryOut)
def get_habits(week: date | None = None, session: Session = Depends(get_session)):
    return habit_service.summary(session, week)


class HistoryHabit(BaseModel):
    id: int
    done: int  # días cumplidos esa semana
    goal: int


class HistoryWeek(BaseModel):
    week_start: date
    habits: list[HistoryHabit]
    steps_average: int | None  # media de pasos de los días con datos


@router.get("/history", response_model=list[HistoryWeek])
def habits_history(weeks: int = Query(default=26, ge=1, le=104), session: Session = Depends(get_session)):
    """Cada semana (de la actual hacia atrás) en una línea: el historial de Hábitos."""
    return habit_service.history(session, weeks)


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
