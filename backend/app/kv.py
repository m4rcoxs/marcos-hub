"""Estado pequeño y persistente (último check-in, última sync…). En
serverless la memoria del proceso no sobrevive entre peticiones, así que
todo lo que haya que recordar vive en la base de datos.

Escribir es un solo paso ("insertar o actualizar"): con "busca y, si no
está, crea", dos peticiones que creaban a la vez la misma clave chocaban y
una acababa en error (pasó con las noticias al abrir la app)."""

from sqlalchemy import Integer, String, cast
from sqlalchemy.dialects import postgresql, sqlite
from sqlmodel import Session

from app.db import engine
from app.models import KeyValue

_table = KeyValue.__table__


def _upsert(key: str, value: str, on_conflict):
    insert = postgresql.insert if engine.dialect.name == "postgresql" else sqlite.insert
    stmt = insert(_table).values(key=key, value=value)
    return stmt.on_conflict_do_update(index_elements=["key"], set_={"value": on_conflict(stmt)})


def kv_get(key: str) -> str | None:
    with Session(engine) as session:
        row = session.get(KeyValue, key)
        return row.value if row else None


def kv_set(key: str, value: str) -> None:
    with engine.begin() as conn:
        conn.execute(_upsert(key, value, lambda stmt: stmt.excluded.value))


def kv_incr(key: str) -> int:
    """Suma 1 a un contador y devuelve el nuevo valor, en un solo paso: con
    peticiones a la vez cada una cuenta (leer y luego escribir perdía sumas).
    La clave solo debe guardar números."""
    stmt = _upsert(key, "1", lambda _: cast(cast(_table.c.value, Integer) + 1, String)).returning(_table.c.value)
    with engine.begin() as conn:
        return int(conn.execute(stmt).scalar_one())
