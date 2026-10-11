"""Estado pequeño y persistente (último check-in, última sync…). En
serverless la memoria del proceso no sobrevive entre peticiones, así que
todo lo que haya que recordar vive en la base de datos."""

from sqlmodel import Session

from app.db import engine
from app.models import KeyValue


def kv_get(key: str) -> str | None:
    with Session(engine) as session:
        row = session.get(KeyValue, key)
        return row.value if row else None


def kv_set(key: str, value: str) -> None:
    with Session(engine) as session:
        session.merge(KeyValue(key=key, value=value))
        session.commit()
