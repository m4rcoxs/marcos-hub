"""Suscripciones: lo que se paga cada mes o cada año, y cuánto suma todo."""

from sqlmodel import Session, col, func, select

from app.event_bus import bus
from app.models import Subscription

PERIODS = ("month", "year")


class SubscriptionNotFound(Exception):
    pass


def _notify() -> None:
    bus.publish("subscriptions.changed")


def _get(session: Session, subscription_id: int) -> Subscription:
    subscription = session.get(Subscription, subscription_id)
    if subscription is None:
        raise SubscriptionNotFound(f"No existe la suscripción {subscription_id}")
    return subscription


# ── Cálculo ─────────────────────────────────────────────────────────
def totals(subscriptions: list[Subscription]) -> tuple[float, float]:
    """(gasto al mes, gasto al año). Una anual cuenta 1/12 en el mes y una
    mensual, 12 veces en el año."""
    yearly = sum(s.amount * (12 if s.period == "month" else 1) for s in subscriptions)
    return round(yearly / 12, 2), round(yearly, 2)


def summary(session: Session) -> dict:
    """Todas las suscripciones con los totales: es lo que devuelve cada ruta,
    así la interfaz no repite la cuenta."""
    subscriptions = list(
        session.exec(select(Subscription).order_by(col(Subscription.position), col(Subscription.id)))
    )
    monthly, yearly = totals(subscriptions)
    return {
        "subscriptions": [
            {"id": s.id, "name": s.name, "amount": s.amount, "period": s.period} for s in subscriptions
        ],
        "monthly_total": monthly,
        "yearly_total": yearly,
    }


# ── Cambios ─────────────────────────────────────────────────────────
def create(session: Session, name: str, amount: float = 0.0, period: str = "month") -> dict:
    last = session.exec(select(func.max(Subscription.position))).one()
    position = (last + 1.0) if last is not None else 0.0
    session.add(Subscription(name=name.strip(), amount=amount, period=period, position=position))
    session.commit()
    _notify()
    return summary(session)


def update(session: Session, subscription_id: int, **changes) -> dict:
    """`changes` solo trae lo que se quiere tocar."""
    subscription = _get(session, subscription_id)
    for key, value in changes.items():
        setattr(subscription, key, value.strip() if isinstance(value, str) else value)
    session.add(subscription)
    session.commit()
    _notify()
    return summary(session)


def delete(session: Session, subscription_id: int) -> dict:
    session.delete(_get(session, subscription_id))
    session.commit()
    _notify()
    return summary(session)
