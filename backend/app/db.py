from collections.abc import Iterator
from pathlib import Path

from sqlalchemy import inspect
from sqlalchemy.exc import DBAPIError
from sqlmodel import Session, SQLModel, create_engine

from app.config import get_settings

_settings = get_settings()
_url = _settings.sqlalchemy_url

if _url.startswith("sqlite"):
    if _settings.serverless:
        raise RuntimeError(
            "En serverless no hay disco persistente: pon en DATABASE_URL la cadena de "
            "conexión de Postgres (Supabase → Connect → Transaction pooler)."
        )
    if _url.startswith("sqlite:///./"):
        Path(_url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(_url, connect_args={"check_same_thread": False})
else:
    # Postgres tras un pooler en modo transacción (Supabase): sin sentencias
    # preparadas, y conexiones que se comprueban porque la instancia puede
    # haber estado congelada entre peticiones.
    engine = create_engine(
        _url,
        connect_args={"prepare_threshold": None},
        pool_size=2,
        max_overflow=3,
        pool_pre_ping=True,
        pool_recycle=300,
    )


def init_db() -> None:
    from app import models  # noqa: F401  (registra las tablas)

    SQLModel.metadata.create_all(engine)
    _add_missing_columns()
    _lock_down_tables()


def _lock_down_tables() -> None:
    """Supabase publica las tablas de `public` en su API REST, accesible con
    la clave anónima. Con RLS activado y sin políticas esa vía queda cerrada;
    el backend no se ve afectado porque se conecta como dueño de las tablas."""
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        for table in SQLModel.metadata.sorted_tables:
            conn.exec_driver_sql(f'ALTER TABLE "{table.name}" ENABLE ROW LEVEL SECURITY')


def _add_missing_columns() -> None:
    """create_all no altera tablas que ya existen: añade aquí las columnas
    nuevas para no perder los datos de una BD anterior."""
    wanted = {
        "planned_date": "DATE",
        "color": "VARCHAR NOT NULL DEFAULT 'orange'",
    }
    existing = {column["name"] for column in inspect(engine).get_columns("task")}
    for name, definition in wanted.items():
        if name in existing:
            continue
        try:
            with engine.begin() as conn:
                conn.exec_driver_sql(f"ALTER TABLE task ADD COLUMN {name} {definition}")
        except DBAPIError:
            # Dos instancias arrancando a la vez: la otra ya la ha añadido.
            if name not in {c["name"] for c in inspect(engine).get_columns("task")}:
                raise


def get_session() -> Iterator[Session]:
    with Session(engine) as session:
        yield session
