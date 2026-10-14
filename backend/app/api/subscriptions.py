from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.db import get_session
from app.services import subscription_service
from app.services.subscription_service import SubscriptionNotFound

router = APIRouter(prefix="/api/subscriptions", tags=["subscriptions"])

Period = Literal["month", "year"]


class SubscriptionOut(BaseModel):
    id: int
    name: str
    amount: float
    period: Period


class SummaryOut(BaseModel):
    subscriptions: list[SubscriptionOut]
    monthly_total: float
    yearly_total: float


class SubscriptionCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    amount: float = Field(default=0, ge=0, le=100_000)
    period: Period = "month"


class SubscriptionUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    amount: float | None = Field(default=None, ge=0, le=100_000)
    period: Period | None = None


def _404(exc: SubscriptionNotFound) -> HTTPException:
    return HTTPException(status_code=404, detail=str(exc))


# Todas las rutas devuelven la lista entera con los totales ya recalculados.
@router.get("", response_model=SummaryOut)
def list_subscriptions(session: Session = Depends(get_session)):
    return subscription_service.summary(session)


@router.post("", response_model=SummaryOut, status_code=201)
def create_subscription(body: SubscriptionCreate, session: Session = Depends(get_session)):
    return subscription_service.create(session, body.name, body.amount, body.period)


@router.patch("/{subscription_id}", response_model=SummaryOut)
def update_subscription(subscription_id: int, body: SubscriptionUpdate, session: Session = Depends(get_session)):
    # Ningún campo admite "borrarse": un null se ignora.
    changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    try:
        return subscription_service.update(session, subscription_id, **changes)
    except SubscriptionNotFound as exc:
        raise _404(exc) from exc


@router.delete("/{subscription_id}", response_model=SummaryOut)
def delete_subscription(subscription_id: int, session: Session = Depends(get_session)):
    try:
        return subscription_service.delete(session, subscription_id)
    except SubscriptionNotFound as exc:
        raise _404(exc) from exc
